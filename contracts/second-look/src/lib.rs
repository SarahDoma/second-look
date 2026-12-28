//! Second Look: a savings vault with a scam brake.
//!
//! Payments to trusted contacts leave immediately. Everything else waits, and
//! while it waits the owner or their guardian can cancel it.
//!
//! One rule shapes the whole contract: a change that makes a vault safer
//! applies at once, and a change that makes it weaker has to wait in the same
//! queue as a payment. Without that, a scammer would simply talk the owner into
//! trusting a new address or switching the delay off.
//!
//! The guardian can stop things but can never move money. They also cannot
//! block their own removal, so a hostile or absent guardian can slow the owner
//! down for a limited time but cannot hold the savings hostage.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, Address, Env, Vec,
};

/// Shortest waiting period, in seconds. Kept low so the flow can be demoed live.
pub const MIN_DELAY: u64 = 60;
/// Longest waiting period, in seconds (7 days).
pub const MAX_DELAY: u64 = 7 * 24 * 60 * 60;
/// Replacing or removing a guardian takes this many times the normal delay,
/// because the guardian is told about it but cannot veto it.
pub const GUARDIAN_NOTICE: u64 = 3;
/// Limits on the per-vault lists, so their storage cost stays bounded.
pub const MAX_PENDING: u32 = 20;
pub const MAX_INITIAL_CONTACTS: u32 = 10;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 60 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    VaultExists = 1,
    VaultNotFound = 2,
    InvalidAmount = 3,
    InsufficientBalance = 4,
    InvalidDelay = 5,
    InvalidGuardian = 6,
    InvalidContact = 7,
    InvalidRecipient = 8,
    AlreadyTrusted = 9,
    NotTrusted = 10,
    PendingNotFound = 11,
    TooManyPending = 12,
    TooManyContacts = 13,
    StillWaiting = 14,
    NotAllowed = 15,
    NoChange = 16,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Vault {
    /// Money available to send. Excludes payments that are waiting.
    pub balance: i128,
    /// Waiting period in seconds for anything that needs a second look.
    pub delay: u64,
    pub guardian: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Action {
    /// Pay an address that is not a trusted contact.
    Pay(Address, i128),
    /// Add a trusted contact, who will then be paid without waiting.
    Trust(Address),
    /// Shorten the waiting period.
    SetDelay(u64),
    /// Replace the guardian, or remove them with `None`.
    SetGuardian(Option<Address>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pending {
    pub owner: Address,
    pub action: Action,
    /// Ledger timestamp from which `execute` is allowed.
    pub unlock_at: u64,
}

#[contracttype]
enum DataKey {
    Token,
    NextId,
    Vault(Address),
    Trusted(Address, Address),
    Pending(u64),
    PendingIds(Address),
}

#[contractevent]
pub struct Opened {
    #[topic]
    pub owner: Address,
    pub guardian: Option<Address>,
    pub delay: u64,
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub owner: Address,
    pub from: Address,
    pub amount: i128,
}

/// A payment to a trusted contact, made without waiting.
#[contractevent]
pub struct Sent {
    #[topic]
    pub owner: Address,
    pub to: Address,
    pub amount: i128,
}

/// Something now needs a second look. This is what a guardian's app watches.
#[contractevent]
pub struct Queued {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: u64,
    pub action: Action,
    pub unlock_at: u64,
}

#[contractevent]
pub struct Cancelled {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: u64,
    pub by: Address,
}

#[contractevent]
pub struct Executed {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: u64,
}

/// A change that made the vault safer, and so applied immediately.
#[contractevent]
pub struct Tightened {
    #[topic]
    pub owner: Address,
    pub delay: u64,
    pub guardian: Option<Address>,
}

#[contractevent]
pub struct Untrusted {
    #[topic]
    pub owner: Address,
    pub contact: Address,
}

#[contract]
pub struct SecondLook;

#[contractimpl]
impl SecondLook {
    /// Every vault in this deployment holds the same token. There is no admin
    /// and no upgrade path.
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::NextId, &1u64);
    }

    /// Open an empty vault. Contacts listed here are trusted straight away,
    /// which is safe because there is no money in the vault yet.
    pub fn open(
        env: Env,
        owner: Address,
        guardian: Option<Address>,
        delay: u64,
        contacts: Vec<Address>,
    ) {
        owner.require_auth();
        if env
            .storage()
            .persistent()
            .has(&DataKey::Vault(owner.clone()))
        {
            panic_with_error!(&env, Error::VaultExists);
        }
        check_delay(&env, delay);
        check_guardian(&env, &owner, &guardian);
        if contacts.len() > MAX_INITIAL_CONTACTS {
            panic_with_error!(&env, Error::TooManyContacts);
        }
        for contact in contacts.iter() {
            check_contact(&env, &owner, &contact);
            set_trusted(&env, &owner, &contact);
        }
        save_vault(
            &env,
            &owner,
            &Vault {
                balance: 0,
                delay,
                guardian: guardian.clone(),
            },
        );
        Opened {
            owner,
            guardian,
            delay,
        }
        .publish(&env);
    }

    /// Add money to a vault. Anyone can top up anyone's vault.
    pub fn deposit(env: Env, from: Address, owner: Address, amount: i128) {
        from.require_auth();
        check_amount(&env, amount);
        // The contract paying itself would credit a vault with other people's money.
        if from == env.current_contract_address() {
            panic_with_error!(&env, Error::NotAllowed);
        }
        let mut vault = load_vault(&env, &owner);
        vault.balance += amount;
        save_vault(&env, &owner, &vault);
        token(&env).transfer(&from, env.current_contract_address(), &amount);
        Deposited {
            owner,
            from,
            amount,
        }
        .publish(&env);
    }

    /// Pay someone. Returns `None` if they are trusted and were paid at once,
    /// or the id of the waiting payment.
    ///
    /// The owner's own wallet gets no special treatment: "move it to your own
    /// account first" is a standard step in these scams.
    pub fn send(env: Env, owner: Address, to: Address, amount: i128) -> Option<u64> {
        owner.require_auth();
        check_amount(&env, amount);
        if to == env.current_contract_address() {
            panic_with_error!(&env, Error::InvalidRecipient);
        }
        let mut vault = load_vault(&env, &owner);
        if amount > vault.balance {
            panic_with_error!(&env, Error::InsufficientBalance);
        }
        vault.balance -= amount;
        save_vault(&env, &owner, &vault);

        if trusted(&env, &owner, &to) {
            token(&env).transfer(&env.current_contract_address(), &to, &amount);
            Sent { owner, to, amount }.publish(&env);
            None
        } else {
            Some(queue(&env, &owner, Action::Pay(to, amount), vault.delay))
        }
    }

    /// Ask to add a trusted contact. Always waits.
    pub fn trust(env: Env, owner: Address, contact: Address) -> u64 {
        owner.require_auth();
        let vault = load_vault(&env, &owner);
        check_contact(&env, &owner, &contact);
        if trusted(&env, &owner, &contact) {
            panic_with_error!(&env, Error::AlreadyTrusted);
        }
        queue(&env, &owner, Action::Trust(contact), vault.delay)
    }

    /// Stop trusting a contact. Applies immediately.
    pub fn untrust(env: Env, owner: Address, contact: Address) {
        owner.require_auth();
        if !trusted(&env, &owner, &contact) {
            panic_with_error!(&env, Error::NotTrusted);
        }
        env.storage()
            .persistent()
            .remove(&DataKey::Trusted(owner.clone(), contact.clone()));
        Untrusted { owner, contact }.publish(&env);
    }

    /// Change the waiting period. Longer applies immediately and returns
    /// `None`. Shorter waits out the current period and returns an id.
    pub fn set_delay(env: Env, owner: Address, delay: u64) -> Option<u64> {
        owner.require_auth();
        check_delay(&env, delay);
        let mut vault = load_vault(&env, &owner);
        if delay == vault.delay {
            panic_with_error!(&env, Error::NoChange);
        }
        if delay < vault.delay {
            return Some(queue(&env, &owner, Action::SetDelay(delay), vault.delay));
        }
        vault.delay = delay;
        save_vault(&env, &owner, &vault);
        tightened(&env, owner, vault);
        None
    }

    /// Change the guardian. Adding a first guardian applies immediately and
    /// returns `None`. Replacing or removing one waits `GUARDIAN_NOTICE` times
    /// the normal period and returns an id.
    pub fn set_guardian(env: Env, owner: Address, guardian: Option<Address>) -> Option<u64> {
        owner.require_auth();
        check_guardian(&env, &owner, &guardian);
        let mut vault = load_vault(&env, &owner);
        if guardian == vault.guardian {
            panic_with_error!(&env, Error::NoChange);
        }
        if vault.guardian.is_some() {
            let wait = vault.delay * GUARDIAN_NOTICE;
            return Some(queue(&env, &owner, Action::SetGuardian(guardian), wait));
        }
        vault.guardian = guardian;
        save_vault(&env, &owner, &vault);
        tightened(&env, owner, vault);
        None
    }

    /// Stop something that is waiting. The owner can cancel anything. The
    /// guardian can cancel anything except a change of guardian.
    ///
    /// This works until the item is executed, even after its wait is over, so a
    /// payment to an address that can't receive the token is never stuck.
    pub fn cancel(env: Env, caller: Address, id: u64) {
        caller.require_auth();
        let pending = load_pending(&env, id);
        let mut vault = load_vault(&env, &pending.owner);

        if caller != pending.owner {
            let is_guardian = vault.guardian.as_ref() == Some(&caller);
            let is_guardian_change = matches!(pending.action, Action::SetGuardian(_));
            if !is_guardian || is_guardian_change {
                panic_with_error!(&env, Error::NotAllowed);
            }
        }

        remove_pending(&env, &pending.owner, id);
        if let Action::Pay(_, amount) = pending.action {
            vault.balance += amount;
            save_vault(&env, &pending.owner, &vault);
        }
        Cancelled {
            owner: pending.owner,
            id,
            by: caller,
        }
        .publish(&env);
    }

    /// Carry out something whose wait is over. Anyone can call this: the owner
    /// already approved it, and the outcome is fixed. It lets a recipient
    /// collect their payment without needing the owner to come back.
    pub fn execute(env: Env, id: u64) {
        let pending = load_pending(&env, id);
        if env.ledger().timestamp() < pending.unlock_at {
            panic_with_error!(&env, Error::StillWaiting);
        }
        let owner = pending.owner;
        remove_pending(&env, &owner, id);

        match pending.action {
            Action::Pay(to, amount) => {
                token(&env).transfer(&env.current_contract_address(), &to, &amount);
            }
            Action::Trust(contact) => set_trusted(&env, &owner, &contact),
            Action::SetDelay(delay) => {
                let mut vault = load_vault(&env, &owner);
                vault.delay = delay;
                save_vault(&env, &owner, &vault);
            }
            Action::SetGuardian(guardian) => {
                let mut vault = load_vault(&env, &owner);
                vault.guardian = guardian;
                save_vault(&env, &owner, &vault);
            }
        }
        Executed { owner, id }.publish(&env);
    }

    pub fn token(env: Env) -> Address {
        token(&env).address
    }

    pub fn vault(env: Env, owner: Address) -> Vault {
        load_vault(&env, &owner)
    }

    pub fn is_trusted(env: Env, owner: Address, contact: Address) -> bool {
        trusted(&env, &owner, &contact)
    }

    pub fn pending(env: Env, id: u64) -> Pending {
        load_pending(&env, id)
    }

    /// Ids of everything waiting on this vault, oldest first.
    pub fn pending_ids(env: Env, owner: Address) -> Vec<u64> {
        load_pending_ids(&env, &owner)
    }
}

fn check_amount(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
}

fn check_delay(env: &Env, delay: u64) {
    if !(MIN_DELAY..=MAX_DELAY).contains(&delay) {
        panic_with_error!(env, Error::InvalidDelay);
    }
}

fn check_guardian(env: &Env, owner: &Address, guardian: &Option<Address>) {
    if guardian.as_ref() == Some(owner) {
        panic_with_error!(env, Error::InvalidGuardian);
    }
}

/// The owner can't be their own trusted contact, since that would let the whole
/// vault be emptied through their everyday wallet without a second look.
fn check_contact(env: &Env, owner: &Address, contact: &Address) {
    if contact == owner || *contact == env.current_contract_address() {
        panic_with_error!(env, Error::InvalidContact);
    }
}

fn token(env: &Env) -> TokenClient<'_> {
    let address: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    TokenClient::new(env, &address)
}

fn load_vault(env: &Env, owner: &Address) -> Vault {
    env.storage()
        .persistent()
        .get(&DataKey::Vault(owner.clone()))
        .unwrap_or_else(|| panic_with_error!(env, Error::VaultNotFound))
}

fn save_vault(env: &Env, owner: &Address, vault: &Vault) {
    let key = DataKey::Vault(owner.clone());
    env.storage().persistent().set(&key, vault);
    keep_alive(env, &key);
}

fn trusted(env: &Env, owner: &Address, contact: &Address) -> bool {
    let key = DataKey::Trusted(owner.clone(), contact.clone());
    env.storage().persistent().has(&key)
}

fn set_trusted(env: &Env, owner: &Address, contact: &Address) {
    let key = DataKey::Trusted(owner.clone(), contact.clone());
    env.storage().persistent().set(&key, &());
    keep_alive(env, &key);
}

fn queue(env: &Env, owner: &Address, action: Action, wait: u64) -> u64 {
    let mut ids = load_pending_ids(env, owner);
    if ids.len() >= MAX_PENDING {
        panic_with_error!(env, Error::TooManyPending);
    }
    let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap();
    env.storage().instance().set(&DataKey::NextId, &(id + 1));

    let unlock_at = env.ledger().timestamp() + wait;
    let key = DataKey::Pending(id);
    env.storage().persistent().set(
        &key,
        &Pending {
            owner: owner.clone(),
            action: action.clone(),
            unlock_at,
        },
    );
    keep_alive(env, &key);

    ids.push_back(id);
    save_pending_ids(env, owner, &ids);

    Queued {
        owner: owner.clone(),
        id,
        action,
        unlock_at,
    }
    .publish(env);
    id
}

fn load_pending(env: &Env, id: u64) -> Pending {
    env.storage()
        .persistent()
        .get(&DataKey::Pending(id))
        .unwrap_or_else(|| panic_with_error!(env, Error::PendingNotFound))
}

fn remove_pending(env: &Env, owner: &Address, id: u64) {
    env.storage().persistent().remove(&DataKey::Pending(id));
    let mut ids = load_pending_ids(env, owner);
    if let Some(index) = ids.first_index_of(id) {
        ids.remove(index);
    }
    save_pending_ids(env, owner, &ids);
}

fn load_pending_ids(env: &Env, owner: &Address) -> Vec<u64> {
    env.storage()
        .persistent()
        .get(&DataKey::PendingIds(owner.clone()))
        .unwrap_or_else(|| Vec::new(env))
}

fn save_pending_ids(env: &Env, owner: &Address, ids: &Vec<u64>) {
    let key = DataKey::PendingIds(owner.clone());
    if ids.is_empty() {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, ids);
        keep_alive(env, &key);
    }
}

fn keep_alive(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn tightened(env: &Env, owner: Address, vault: Vault) {
    Tightened {
        owner,
        delay: vault.delay,
        guardian: vault.guardian,
    }
    .publish(env);
}

#[cfg(test)]
mod test;

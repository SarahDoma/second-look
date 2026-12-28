extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    vec, IntoVal,
};

const HOUR: u64 = 3_600;
const START: i128 = 1_000;

/// One vault holding 1,000, with a guardian, one trusted contact and a
/// one-hour wait.
struct Setup {
    env: Env,
    vault: SecondLookClient<'static>,
    token: TokenClient<'static>,
    owner: Address,
    guardian: Address,
    friend: Address,
    scammer: Address,
}

impl Setup {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_800_000_000);

        let issuer = Address::generate(&env);
        let asset = env.register_stellar_asset_contract_v2(issuer).address();
        let id = env.register(SecondLook, (asset.clone(),));
        let s = Setup {
            vault: SecondLookClient::new(&env, &id),
            token: TokenClient::new(&env, &asset),
            owner: Address::generate(&env),
            guardian: Address::generate(&env),
            friend: Address::generate(&env),
            scammer: Address::generate(&env),
            env,
        };
        s.vault.open(
            &s.owner,
            &Some(s.guardian.clone()),
            &HOUR,
            &vec![&s.env, s.friend.clone()],
        );
        s.fund(&s.owner, START);
        s.vault.deposit(&s.owner, &s.owner, &START);
        s
    }

    fn fund(&self, to: &Address, amount: i128) {
        StellarAssetClient::new(&self.env, &self.token.address).mint(to, &amount);
    }

    fn wait(&self, seconds: u64) {
        let now = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(now + seconds);
    }

    fn balance(&self) -> i128 {
        self.vault.vault(&self.owner).balance
    }
}

/// Assert that a `try_` call failed with this exact contract error.
macro_rules! assert_err {
    ($call:expr, $err:expr) => {
        match $call {
            Err(Ok(e)) => assert_eq!(e, $err.into()),
            other => panic!("expected {:?}, got {:?}", $err, other.is_ok()),
        }
    };
}

// --- Paying people -------------------------------------------------------

#[test]
fn trusted_contact_is_paid_immediately() {
    let s = Setup::new();
    assert_eq!(s.vault.send(&s.owner, &s.friend, &300), None);
    assert_eq!(s.token.balance(&s.friend), 300);
    assert_eq!(s.balance(), 700);
    assert!(s.vault.pending_ids(&s.owner).is_empty());
}

#[test]
fn new_recipient_waits_the_full_delay() {
    let s = Setup::new();
    let id = s.vault.send(&s.owner, &s.scammer, &300).unwrap();
    assert_eq!(s.token.balance(&s.scammer), 0);
    assert_eq!(s.balance(), 700);
    assert_eq!(s.vault.pending_ids(&s.owner), vec![&s.env, id]);

    s.wait(HOUR - 1);
    assert_err!(s.vault.try_execute(&id), Error::StillWaiting);
    assert_eq!(s.token.balance(&s.scammer), 0);

    s.wait(1);
    s.vault.execute(&id);
    assert_eq!(s.token.balance(&s.scammer), 300);
    assert!(s.vault.pending_ids(&s.owner).is_empty());
}

#[test]
fn payment_cannot_be_executed_twice() {
    let s = Setup::new();
    let id = s.vault.send(&s.owner, &s.scammer, &300).unwrap();
    s.wait(HOUR);
    s.vault.execute(&id);
    assert_err!(s.vault.try_execute(&id), Error::PendingNotFound);
    assert_err!(s.vault.try_cancel(&s.owner, &id), Error::PendingNotFound);
    assert_eq!(s.token.balance(&s.scammer), 300);
}

#[test]
fn waiting_money_cannot_be_spent_again() {
    let s = Setup::new();
    s.vault.send(&s.owner, &s.scammer, &800);
    assert_err!(
        s.vault.try_send(&s.owner, &s.friend, &300),
        Error::InsufficientBalance
    );
}

#[test]
fn bad_payments_are_rejected() {
    let s = Setup::new();
    for amount in [0, -5, i128::MIN] {
        assert_err!(
            s.vault.try_send(&s.owner, &s.friend, &amount),
            Error::InvalidAmount
        );
        assert_err!(
            s.vault.try_deposit(&s.owner, &s.owner, &amount),
            Error::InvalidAmount
        );
    }
    assert_err!(
        s.vault.try_send(&s.owner, &s.friend, &(START + 1)),
        Error::InsufficientBalance
    );
    assert_err!(
        s.vault.try_send(&s.owner, &s.vault.address, &10),
        Error::InvalidRecipient
    );
    assert_eq!(s.balance(), START);
}

// --- Cancelling ----------------------------------------------------------

#[test]
fn guardian_cancels_and_the_money_returns_to_the_vault() {
    let s = Setup::new();
    let id = s.vault.send(&s.owner, &s.scammer, &900).unwrap();
    s.vault.cancel(&s.guardian, &id);
    assert_eq!(s.balance(), START);
    assert_eq!(s.token.balance(&s.guardian), 0);

    s.wait(HOUR);
    assert_err!(s.vault.try_execute(&id), Error::PendingNotFound);
    assert_eq!(s.token.balance(&s.scammer), 0);
}

#[test]
fn owner_can_change_their_mind() {
    let s = Setup::new();
    let id = s.vault.send(&s.owner, &s.scammer, &900).unwrap();
    s.vault.cancel(&s.owner, &id);
    assert_eq!(s.balance(), START);
}

#[test]
fn strangers_and_recipients_cannot_cancel() {
    let s = Setup::new();
    let id = s.vault.send(&s.owner, &s.scammer, &900).unwrap();
    for caller in [&s.scammer, &s.friend] {
        assert_err!(s.vault.try_cancel(caller, &id), Error::NotAllowed);
    }
}

#[test]
fn guardian_of_one_vault_has_no_power_over_another() {
    let s = Setup::new();
    let other = Address::generate(&s.env);
    s.vault.open(&other, &None, &HOUR, &vec![&s.env]);
    s.fund(&other, 50);
    s.vault.deposit(&other, &other, &50);
    let id = s.vault.send(&other, &s.scammer, &50).unwrap();
    assert_err!(s.vault.try_cancel(&s.guardian, &id), Error::NotAllowed);
    assert_err!(s.vault.try_cancel(&s.owner, &id), Error::NotAllowed);
}

#[test]
fn undeliverable_payment_can_still_be_cancelled() {
    let s = Setup::new();
    // An ordinary account with no trustline can't receive this asset.
    let no_trustline = Address::from_str(
        &s.env,
        "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ",
    );
    let id = s.vault.send(&s.owner, &no_trustline, &400).unwrap();
    s.wait(HOUR);
    assert!(s.vault.try_execute(&id).is_err());
    // The failed attempt changed nothing, so the money is recoverable.
    s.vault.cancel(&s.owner, &id);
    assert_eq!(s.balance(), START);
}

// --- Ways a scammer might coach the owner around the wait ----------------

#[test]
fn scam_trust_me_first() {
    let s = Setup::new();
    let id = s.vault.trust(&s.owner, &s.scammer);
    assert!(!s.vault.is_trusted(&s.owner, &s.scammer));
    assert!(s.vault.send(&s.owner, &s.scammer, &500).is_some());

    s.vault.cancel(&s.guardian, &id);
    s.wait(HOUR);
    assert_err!(s.vault.try_execute(&id), Error::PendingNotFound);
    assert!(!s.vault.is_trusted(&s.owner, &s.scammer));
}

#[test]
fn scam_turn_the_delay_down() {
    let s = Setup::new();
    let id = s.vault.set_delay(&s.owner, &MIN_DELAY).unwrap();
    assert_eq!(s.vault.vault(&s.owner).delay, HOUR);

    // A payment made meanwhile still gets the original wait.
    let pay = s.vault.send(&s.owner, &s.scammer, &500).unwrap();
    s.wait(MIN_DELAY);
    assert_err!(s.vault.try_execute(&pay), Error::StillWaiting);
    s.vault.cancel(&s.guardian, &id);
    assert_eq!(s.vault.vault(&s.owner).delay, HOUR);
}

#[test]
fn scam_remove_your_guardian() {
    let s = Setup::new();
    let removal = s.vault.set_guardian(&s.owner, &None).unwrap();
    let pay = s.vault.send(&s.owner, &s.scammer, &500).unwrap();

    // The payment unlocks long before the guardian is gone.
    s.wait(HOUR);
    assert_err!(s.vault.try_execute(&removal), Error::StillWaiting);
    s.vault.cancel(&s.guardian, &pay);
    assert_eq!(s.balance(), START);
}

#[test]
fn scam_swap_in_a_new_guardian() {
    let s = Setup::new();
    let swap = Some(s.scammer.clone());
    assert!(s.vault.set_guardian(&s.owner, &swap).is_some());
    assert_eq!(s.vault.vault(&s.owner).guardian, Some(s.guardian.clone()));
}

#[test]
fn scam_move_it_to_your_own_wallet_first() {
    let s = Setup::new();
    assert!(s.vault.send(&s.owner, &s.owner, &500).is_some());
    assert_eq!(s.token.balance(&s.owner), 0);
    assert_err!(s.vault.try_trust(&s.owner, &s.owner), Error::InvalidContact);
}

// --- The guardian's limits -----------------------------------------------

#[test]
fn guardian_cannot_block_their_own_removal() {
    let s = Setup::new();
    let id = s.vault.set_guardian(&s.owner, &None).unwrap();
    assert_err!(s.vault.try_cancel(&s.guardian, &id), Error::NotAllowed);

    s.wait(HOUR * GUARDIAN_NOTICE);
    s.vault.execute(&id);
    assert_eq!(s.vault.vault(&s.owner).guardian, None);

    // With the hostile guardian gone, payments go through again.
    let pay = s.vault.send(&s.owner, &s.scammer, &10).unwrap();
    assert_err!(s.vault.try_cancel(&s.guardian, &pay), Error::NotAllowed);
}

#[test]
fn owner_can_call_off_a_guardian_change() {
    let s = Setup::new();
    let id = s.vault.set_guardian(&s.owner, &None).unwrap();
    s.vault.cancel(&s.owner, &id);
    assert_eq!(s.vault.vault(&s.owner).guardian, Some(s.guardian.clone()));
}

// --- Settings ------------------------------------------------------------

#[test]
fn trust_takes_effect_after_the_wait() {
    let s = Setup::new();
    let shop = Address::generate(&s.env);
    let id = s.vault.trust(&s.owner, &shop);
    s.wait(HOUR);
    s.vault.execute(&id);
    assert_eq!(s.vault.send(&s.owner, &shop, &25), None);
    assert_eq!(s.token.balance(&shop), 25);
    assert_err!(s.vault.try_trust(&s.owner, &shop), Error::AlreadyTrusted);
}

#[test]
fn untrust_is_immediate() {
    let s = Setup::new();
    s.vault.untrust(&s.owner, &s.friend);
    assert!(s.vault.send(&s.owner, &s.friend, &10).is_some());
    assert_err!(s.vault.try_untrust(&s.owner, &s.friend), Error::NotTrusted);
}

#[test]
fn longer_delay_is_immediate_and_shorter_waits() {
    let s = Setup::new();
    assert_eq!(s.vault.set_delay(&s.owner, &(2 * HOUR)), None);
    assert_eq!(s.vault.vault(&s.owner).delay, 2 * HOUR);

    let id = s.vault.set_delay(&s.owner, &HOUR).unwrap();
    s.wait(2 * HOUR);
    s.vault.execute(&id);
    assert_eq!(s.vault.vault(&s.owner).delay, HOUR);
    assert_err!(s.vault.try_set_delay(&s.owner, &HOUR), Error::NoChange);
}

#[test]
fn delay_limits_are_enforced() {
    let s = Setup::new();
    for delay in [0, MIN_DELAY - 1, MAX_DELAY + 1, u64::MAX] {
        assert_err!(s.vault.try_set_delay(&s.owner, &delay), Error::InvalidDelay);
    }
}

#[test]
fn first_guardian_is_added_immediately() {
    let s = Setup::new();
    let other = Address::generate(&s.env);
    s.vault.open(&other, &None, &HOUR, &vec![&s.env]);
    let guardian = Some(s.guardian.clone());
    assert_eq!(s.vault.set_guardian(&other, &guardian), None);
    assert_eq!(s.vault.vault(&other).guardian, guardian);
    assert_err!(
        s.vault.try_set_guardian(&other, &Some(other.clone())),
        Error::InvalidGuardian
    );
}

#[test]
fn opening_a_vault_checks_its_inputs() {
    let s = Setup::new();
    let new = Address::generate(&s.env);
    let none = vec![&s.env];
    assert_err!(
        s.vault.try_open(&s.owner, &None, &HOUR, &none),
        Error::VaultExists
    );
    assert_err!(
        s.vault.try_open(&new, &Some(new.clone()), &HOUR, &none),
        Error::InvalidGuardian
    );
    assert_err!(
        s.vault.try_open(&new, &None, &0, &none),
        Error::InvalidDelay
    );
    assert_err!(
        s.vault
            .try_open(&new, &None, &HOUR, &vec![&s.env, new.clone()]),
        Error::InvalidContact
    );
    let mut many = vec![&s.env];
    for _ in 0..=MAX_INITIAL_CONTACTS {
        many.push_back(Address::generate(&s.env));
    }
    assert_err!(
        s.vault.try_open(&new, &None, &HOUR, &many),
        Error::TooManyContacts
    );
    assert_err!(s.vault.try_vault(&new), Error::VaultNotFound);
}

#[test]
fn anyone_can_top_up_but_only_an_open_vault() {
    let s = Setup::new();
    s.fund(&s.friend, 75);
    s.vault.deposit(&s.friend, &s.owner, &50);
    assert_eq!(s.balance(), START + 50);
    assert_err!(
        s.vault.try_deposit(&s.friend, &s.friend, &25),
        Error::VaultNotFound
    );
    assert_eq!(s.token.balance(&s.friend), 25);
}

#[test]
fn waiting_list_is_capped_and_frees_up() {
    let s = Setup::new();
    for _ in 0..MAX_PENDING {
        s.vault.send(&s.owner, &s.scammer, &1);
    }
    assert_err!(
        s.vault.try_send(&s.owner, &s.scammer, &1),
        Error::TooManyPending
    );
    // Trusted payments never join the list, so they still work.
    assert_eq!(s.vault.send(&s.owner, &s.friend, &1), None);

    let first = s.vault.pending_ids(&s.owner).first_unchecked();
    s.vault.cancel(&s.guardian, &first);
    assert!(s.vault.send(&s.owner, &s.scammer, &1).is_some());
}

// --- Who has to sign -----------------------------------------------------

#[test]
fn owner_actions_need_the_owners_signature() {
    let s = Setup::new();
    let id = s.vault.send(&s.owner, &s.scammer, &100).unwrap();
    let new = Address::generate(&s.env);
    s.env.set_auths(&[]);

    assert!(s.vault.try_send(&s.owner, &s.friend, &1).is_err());
    assert!(s.vault.try_trust(&s.owner, &s.scammer).is_err());
    assert!(s.vault.try_untrust(&s.owner, &s.friend).is_err());
    assert!(s.vault.try_set_delay(&s.owner, &(2 * HOUR)).is_err());
    assert!(s.vault.try_set_guardian(&s.owner, &None).is_err());
    assert!(s.vault.try_cancel(&s.owner, &id).is_err());
    assert!(s.vault.try_cancel(&s.guardian, &id).is_err());
    assert!(s.vault.try_deposit(&s.owner, &s.owner, &1).is_err());
    assert!(s.vault.try_open(&new, &None, &HOUR, &vec![&s.env]).is_err());
    assert_eq!(s.balance(), START - 100);

    // Executing needs nobody's signature once the wait is over.
    s.wait(HOUR);
    s.vault.execute(&id);
    assert_eq!(s.token.balance(&s.scammer), 100);
}

#[test]
fn a_scammers_signature_does_not_stand_in_for_the_owners() {
    let s = Setup::new();
    let args = (&s.owner, &s.scammer, 100i128).into_val(&s.env);
    let result = s
        .vault
        .mock_auths(&[MockAuth {
            address: &s.scammer,
            invoke: &MockAuthInvoke {
                contract: &s.vault.address,
                fn_name: "send",
                args,
                sub_invokes: &[],
            },
        }])
        .try_send(&s.owner, &s.scammer, &100);
    assert!(result.is_err());
}

// --- Money is never created or lost --------------------------------------

/// Run a long random mix of operations over three vaults. After every step the
/// tokens the contract holds must equal the vault balances plus what's waiting.
#[test]
fn books_always_balance() {
    let s = Setup::new();
    let mut people = std::vec![s.owner.clone()];
    for _ in 0..2 {
        let p = Address::generate(&s.env);
        let guardian = Some(s.guardian.clone());
        s.vault
            .open(&p, &guardian, &HOUR, &vec![&s.env, s.friend.clone()]);
        people.push(p);
    }
    for p in &people {
        s.fund(p, 5_000);
    }

    // A fixed-seed generator, so a failure can be reproduced.
    let mut seed: u64 = 0x5EC0_4D10;
    let mut next = |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };

    let (mut executed, mut cancelled) = (0, 0);
    for _ in 0..400 {
        let who = &people[next(3) as usize];
        let amount = next(200) as i128;
        let ids = s.vault.pending_ids(who);
        let pick = (!ids.is_empty()).then(|| ids.get_unchecked(next(ids.len() as u64) as u32));
        // Many of these are meant to fail. A failure must not move money either.
        match next(6) {
            0 => drop(s.vault.try_deposit(who, who, &amount)),
            1 => drop(s.vault.try_send(who, &s.friend, &amount)),
            2 => drop(s.vault.try_send(who, &s.scammer, &amount)),
            3 => {
                if let Some(id) = pick {
                    cancelled += s.vault.try_cancel(&s.guardian, &id).is_ok() as u32;
                }
            }
            4 => {
                if let Some(id) = pick {
                    executed += s.vault.try_execute(&id).is_ok() as u32;
                }
            }
            _ => s.wait(next(HOUR)),
        }

        let mut owed = 0;
        for p in &people {
            owed += s.vault.vault(p).balance;
            for id in s.vault.pending_ids(p).iter() {
                if let Action::Pay(_, amount) = s.vault.pending(&id).action {
                    owed += amount;
                }
            }
        }
        assert_eq!(s.token.balance(&s.vault.address), owed);
    }
    // Make sure the run actually exercised both outcomes.
    assert!(executed > 10 && cancelled > 10, "{executed} {cancelled}");
}

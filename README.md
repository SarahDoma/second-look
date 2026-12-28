# Second Look

Savings with a stop button: a vault on Stellar that gives you, and someone you
trust, time to stop a scam payment.

**[Try it live](https://sarahdoma.github.io/second-look/)**

![The start page: Savings with a stop button, above a large red button you can press](docs/1-start.png)

Payments to people you already trust leave immediately. A payment to anyone new
waits, and while it waits you or someone you chose (your guardian) can cancel it.

Many scams work by getting the victim to make the payment themselves, so a
stolen-key defence doesn't help. What helps is time and a second person.

## Try it

Open **https://sarahdoma.github.io/second-look/** and choose **Try a demo
vault**. That creates free testnet accounts and a vault holding 5,000 test XLM.
No wallet is needed.

1. Pay **Ada**, a trusted contact. The money arrives at once.
2. Pay the **"Bank security team"**. The payment waits for a minute instead.
3. Choose **Open Sam's view** and stop it. The money goes back to the vault.

| The owner's screen | The guardian's screen |
|---|---|
| ![A 3,000 XLM payment waiting to leave the vault, with a countdown](docs/2-owner.png) | ![The same payment on the guardian's page, beside a large red STOP button](docs/3-guardian.png) |

To use two devices, open the app on the guardian's one first, choose **Become a
guardian**, and send the invite link to the owner.

## Live on testnet

Contract: [`CBBBAQGTJYL5VTCUUMCDCXPZKRPMLC3URL77GBEUUWWUCHJZQP2TXMVO`](https://stellar.expert/explorer/testnet/contract/CBBBAQGTJYL5VTCUUMCDCXPZKRPMLC3URL77GBEUUWWUCHJZQP2TXMVO)

These transactions show the whole idea on one vault:

| Step | Transaction |
|---|---|
| Owner opens a vault with a guardian and a trusted friend | [`41fb8e10`](https://stellar.expert/explorer/testnet/tx/41fb8e10c2590d26829994e243a2a4dca82ba903e62812b4edc7be1b313062ed) |
| Owner adds 1,000 XLM | [`68443a4c`](https://stellar.expert/explorer/testnet/tx/68443a4c53612338cccdd94fe39e45d08c55c2c7cad967ca07b1b2443fc476ac) |
| Friend is paid 50 XLM at once | [`517a42c0`](https://stellar.expert/explorer/testnet/tx/517a42c063901dc4feb6bed4f42a2534f147e50102f72e28ddf6f7d5224210a8) |
| 500 XLM to a stranger has to wait | [`cc9844bc`](https://stellar.expert/explorer/testnet/tx/cc9844bc6b4b5bc0a85ccbf95715ce0536e3033310bc7ea9fbf2f24a68af74de) |
| Guardian stops it | [`5390818c`](https://stellar.expert/explorer/testnet/tx/5390818ca32ee569d64316b7b20331338dd2437bd81c34511f3c8a355bbf16de) |
| A 10 XLM payment nobody stops goes out after its wait | [`54043ccb`](https://stellar.expert/explorer/testnet/tx/54043ccb398a0148e8bbb36c09e86fde5b385fa868621281b3d27a56967ea761) |

## How it works

| You want to | What happens | Who can cancel |
|---|---|---|
| Pay a trusted contact | Paid immediately | Nobody |
| Pay anyone else, including your own wallet | Waits | You or your guardian |
| Add a trusted contact | Waits | You or your guardian |
| Shorten the waiting period | Waits | You or your guardian |
| Replace or remove your guardian | Waits 3 times as long | Only you |
| Lengthen the wait, drop a contact, add a first guardian | Immediate | Nobody |

The rule behind the table: **a change that makes the vault safer applies at
once, and a change that makes it weaker has to wait.** Otherwise a scammer would
just coach the owner into switching the protection off first.

The guardian can stop things but can never move money. They can't block their
own removal either, so a hostile guardian can delay the owner but not hold the
savings hostage.

## Contract

The code is in [`contracts/second-look/src/lib.rs`](contracts/second-look/src/lib.rs).
One deployment serves many vaults, all holding the same token, which is set when
the contract is deployed. There is no admin and no upgrade path.

| Function | Signed by | Purpose |
|---|---|---|
| `open` | owner | Create a vault with a guardian, a wait and first contacts |
| `deposit` | payer | Add money to any vault |
| `send` | owner | Pay someone, now or after the wait |
| `trust` / `untrust` | owner | Manage trusted contacts |
| `set_delay` / `set_guardian` | owner | Change the protection |
| `cancel` | owner or guardian | Stop something that is waiting |
| `execute` | nobody | Carry out something whose wait is over |

`vault`, `pending`, `pending_ids`, `is_trusted` and `token` are read-only.

## Build and test

The web app needs Node 22.18 or later:

```sh
cd web
npm install
npm test
npm run dev
```

For the contract, you need [Rust](https://rustup.rs) and the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli). The Rust version is
pinned in `rust-toolchain.toml` and installs itself.

```sh
cargo test
stellar contract build
```

On Windows, if linking fails with `LNK1104`, the folder path is too long. Move
the project somewhere shorter or set `CARGO_TARGET_DIR` to a short path.

### Deploy your own copy

This creates a throwaway testnet account and a vault contract that holds
testnet XLM.

```sh
stellar keys generate deployer --network testnet --fund
stellar contract deploy --wasm target/wasm32v1-none/release/second_look.wasm --source deployer --network testnet -- --token $(stellar contract id asset --asset native --network testnet)
```

Then start the web app with `VITE_CONTRACT_ID` set to the new contract's ID.

## Known limits

- It only protects money kept in the vault, not the rest of a wallet.
- Someone can still be talked into waiting, so the guardian has to be paying
  attention. The app can only alert them while its page is open.
- The web app keeps its testnet keys in the browser's local storage. A real
  release would need wallet or passkey support instead.
- Names for contacts are saved only in the owner's browser, so the guardian sees
  addresses.
- The minimum wait is 60 seconds so it can be demoed live. Real savings should
  use hours or days.
- The contract has not been audited. Don't use it with real money.

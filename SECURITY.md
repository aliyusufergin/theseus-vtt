# Security

## The trust model

- **Extensions run with full trust.** They are not sandboxed: an extension's rules run in the server process and its UI runs in every browser at the table. Install only extensions you trust. This is a deliberate design choice, not a vulnerability.
- **The GM link is a secret.** Anyone with it is the GM.
- **Hidden information** (GM-only records, hidden rolls, fogged map areas) is guaranteed not to reach a player's device by the core and the built-in extensions. An extension the GM installs can break that guarantee, and so can a fused build (`FUSION.md`), which may change the core itself; the GM chooses to run one and can go back to the standard build at any time.
- The server is meant for a group you play with, over your local network or a tunnel. It has no accounts and no rate limiting beyond per-connection command limits.

## Reporting a vulnerability

Please report privately through GitHub: **Security → Report a vulnerability** on this repository. Don't open a public issue for it.

Examples of what we want to hear about:

- a way for a player to receive hidden information while only the core and built-in extensions are installed (state, events, chat, map tiles, image downloads);
- a way to act as the GM, or as another player, without their link;
- a way to crash or freeze the server from a player's browser;
- reading or writing files outside the data folder.

We'll acknowledge reports as soon as we can and keep you updated on the fix.

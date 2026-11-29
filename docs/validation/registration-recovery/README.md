# SAFAQAT registration and OTP visual validation

The screenshots use synthetic data in offline Chromium. Images and network responses were served from the static build and controlled fixtures. No live account, mailbox, OTP, or private document appears in this directory.

Compare the registration screenshots with `design/approved/registration-and-upgrades/1000214411.png`. The card keeps the original cart/script lockup, gold perimeter, curved accent and reserved QR area. The RTL and LTR timelines use one primary scroll container, role-specific steps and a gold progress bar. The merchant counter shows one of seven when only the email is verified. At 384 × 824 the card measured about 360 × 164 CSS pixels. A first render exposed bottom-row clipping, which was corrected and rechecked. At widths of 412, 430 and 1440 the measured registration viewport had no horizontal overflow.

Compare the upgrade view with `1000214412.png` for English and `1000214413.png` for Arabic. The active membership route uses a dynamic card and shows the next target only. The approved sample QR is replaced by a pending referral area, and the panel follows the existing marketplace navigation. The decorative treatment is adapted for the live layout and awaits owner visual acceptance.

Compare the email screenshot with `design/approved/otp-email-card.webp`. It preserves the original brand, header, welcome artwork and shield. The obsolete copy-button edges were removed by recropping the approved artwork. The template uses a flush purple background and mutually exclusive HTML and plain-text MIME parts. The code remains selectable if images are blocked. The email link opens an explicit SAFAQAT confirmation action. Gmail's own chrome and rendering are outside the offline comparison.

Automated backend checks cover OTP expiration, resend and attempt limits, stage-only origin checks, code/link races, draft account isolation, cross-session recovery and concurrent-write rejection. Offline browser checks cover focus and touch on the large numeric input, leading zeros and digit normalization, user-initiated paste with a stubbed clipboard, same-browser draft save and reload, phone status restoration, explicit confirmation, and scroll progress. Live Gmail delivery, native notification copy, physical-device autofill and two-device end-to-end recovery remain to be accepted with the authorized tester.

## Staging checkpoint

- Public staging alias is https://safaqat-testing.pages.dev/ and the immutable deployment URL is https://3c16dc76.safaqat-testing.pages.dev/. The deployed source is `631c6f75596d737cab6d0e1e5a960fadc19f9224`.
- Staging D1 applied additive migration `0027_registration_recovery.sql` after a recovery bookmark was recorded. Migration `0026` and existing identifiers were retained. Production was outside the deployment.
- The final Chromium pass exercised catalog page scrolling without a nested container, both upgrade directions and one revealed numeric target. It confirmed that opening the email link did not issue a POST. Clicking the explicit action did.
- Previously saved draft fields survive a new verified session for the same Google subject, email and role. An offline tab can retry unsaved edits while it is still open. Closing that tab before the server acknowledges an edit can lose just that unsynced edit. The only browser persistence added is a role hint for staging startup. Activation, financial progression, benefits and functional referral codes remain gated.

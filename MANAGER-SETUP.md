# PC Manager access

Deploy normally, then sign into the existing owner admin on the intended PC browser.
Open `/admin/manager-setup`, enter the manager mobile and password, and select
**Save account & approve this PC**. This provisions the separate manager account
and replaces any previous PC approval. It does not change an editor account that
uses the same mobile number. Do not place the password in repository files.

Use `/admin` to log in. Approved signed-in PCs open the dashboard directly;
`/manager` also forwards an active session to the dashboard. Open `/editor` for work. Manager tools provide the admin
panel, all editor/post management, and **Fix present**. Press Fix present only
while this PC is on the studio network: it saves the public IP detected by the
server. Browsers cannot verify the Wi-Fi SSID.

The approved browser receives a random HttpOnly device cookie. Both that cookie
and the manager session are required on every request; a password alone cannot
approve another PC. Desktop checks are an additional UI restriction, not hardware
attestation. Clearing browser data requires owner approval again. A copied browser
profile is outside the guarantees of this browser binding.

Passwords use salted scrypt. There is one active manager session, remembered for 30 days of inactivity
(and renewed when used, at most once per day), and five
incorrect password attempts lock the approved browser's login for 15 minutes.
Owner setup can rebind/reset or disable access and revoke existing sessions.
Only the original owner credentials can perform manager setup; manager access
cannot self-approve a replacement PC. Manager records are kept separately in
Mongo `manager_auth` or the ignored `manager-private.json` file.

Manager accounts do not enter editor rankings or receive attendance points.
Editor profiles can be changed through **Manage editors & posts → Edit profile**;
ordinary editors retain their existing assigned-work permissions.

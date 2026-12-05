# Changelog: App shell

## 2026-12-05: Foundation

- Spec: #1 (milestone "Foundation")
- Tickets: #2, #4
- Feature created: the signed-in shell (header, navigation placeholder, home, account menu) and the sign-in and "access not granted" screens, in English and pt-BR.
- The language follows the browser on first visit; a toggle overrides it, is remembered on the device, and is saved to the Owner's preferences so it follows them across devices.
- First database table: `owner_preferences`.

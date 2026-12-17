# VerizonX v2 · Shadcn Admin integration

Upstream: [Satnaing / shadcn-admin](https://github.com/satnaing/shadcn-admin/tree/de00d9aecf83d50a2aba9770fdf25c4811b39281), MIT, copyright 2024 Sat Naing. The original [license notice](public/satnaing-MIT.txt) ships with the admin assets. VerizonX-specific code retains the project license.

- Imported the mobile hook, Header, Main, sidebar, sheet, card, tabs, table, skeleton and separator from that revision. The sidebar retains the VerizonX collapse preference in local storage. Tab lists can scroll on narrow screens.
- TopNav uses existing gateway section actions instead of TanStack Router links. The gateway switcher, operator menu, admin authentication and configuration controls stay on the VerizonX API.
- The upstream Overview chart uses the existing Manila-period revenue series in pesos, not randomly generated amounts. Sales rows and metrics come from the gateway. Screenshot fixtures live only in tools/ui_audit.cjs.
- No upstream demo account, analytics service, sponsored link, remote font or demo backend is needed. No customer-portal changes.

Build with `npm run build` in ui/admin before compiling the gateway. From v2, `VX_TEMPLATE_UI=1 node tools/ui_audit.cjs` runs the mocked layout checks with playwright-core and Chromium installed. It writes previews to artifacts/shadcn-ui. This is a UI check, not a hardware or billing test.

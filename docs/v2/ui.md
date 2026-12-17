# Dynamic UI contract

[Plan](README.md) · [Feature register](features.md) · [Runtime](architecture.md)

Dynamic means the customer can pay and see live state without a page reload, and an operator can change branding, rates and layout without rebuilding Rust. It does not mean executing uploaded templates or scripts. Use lightweight HTML, CSS and JS for the captive customer view. The separate admin app uses React and TypeScript compiled by Vite with Tailwind CSS and local shadcn/ui components. Use Lucide icons, TanStack Query for snapshots, SSE for live updates and bounded polling as fallback. Add TanStack Table and Recharts on demand for reports. No external asset requests. Keep customer and admin branding consistent without shipping React to customers.

## Customer experience

[Open the responsive customer preview](customer-preview.html). Use Preview controls to switch between active, paused, empty, busy, cooldown, outage and reader-offline states. Test voucher: WIFI60. Coin simulation adds the duration shown for each selected denomination independently. No backend, persistent credit, hardware access or real sales. The controls and test hints are preview-only.

Keep VerizonX branding, restrained violet accents, strong contrast and one full-width action per line. No cartoon currency mascot, admin link, support chat, surprise free-time offer or setup explanations. Currency symbols remain text in prices. Keep the page usable at 320 CSS pixels.

```text
VerizonX                      Online
             00:42:16
             Time left

[           Add time              ]
[           Pause time            ]
[           Use voucher           ]

WiFi rates
Price                          Time
₱1                       15 minutes
₱5                           1 hour
₱10                         3 hours

My device
IP address               10.0.0.20
MAC address      02:00:00:00:00:01
```

Example data only. Use a real unboxed two-column table, right-aligned durations, semantic headers and tabular numerals. Keep device information visible for the requesting customer only. Show unavailable values as unknown. Never use a placeholder identity in production.

| State | Main action and visible response |
| --- | --- |
| No session | Insert coin, then Use voucher. No disabled clutter. |
| Requesting | Show connecting dialog immediately. Disable repeat submits. Do not say to insert until the reader confirms. |
| Busy / cooldown | Distinguish another customer from the caller's cooldown. Show retry time only when known. Offer retry when eligible; do not promise a queue position. |
| Ready | Display physical slot name, countdown, confirmed amount, estimated time, Done and Cancel on separate rows. |
| Pulse pending | Mark unconfirmed progress separately. Never announce a completed sale while the amount is unsettled. |
| Cancel after payment | Confirm saved value from the server and offer Continue later. If persistence is uncertain, show a recovery reference instead. |
| Applying access | Show receipt and pending connection; server checks access. Do not invite a second payment. |
| Active / paused | Show remaining balance, applicable validity and pause allowance. Keep Resume available when entitled even if new pauses are disabled. |
| WAN down / reader offline | Identify only the unavailable service. Preserve balances, disable unsafe payments and show recovery automatically. |
| Reconnect | Restore the authoritative snapshot before enabling mutations. Never replay a payment automatically with a new ID. |

## Responsive SaaS-style sales

[Interactive sales preview](sales-preview.html) · [Admin and OTA navigation preview](admin-preview.html). Offline mockups only; all records and package states are synthetic. No installation, account or payment operations occur.

Sales uses a calm violet accent, tabular amounts, three summary metrics, a selectable revenue chart and a channel mix. On phones, prioritize the revenue total, stack charts and reflow each transaction into a labeled summary. Preserve period and filters while paging. The preview uses fixed sample periods ending 14 December 2026, trailing seven and thirty days, and calendar year to date. Production labels must show actual date boundaries in the site timezone.

Period selection updates metrics, charts and transactions together. Search, product, status and channel narrow the table and full filtered export, not the headline numbers. Only completed sales contribute to revenue. Count paid voucher issuance once, never redemption or promotional grants. Display freshness and keep the last valid report visible during disconnection.

## Headless boot and browser administration

No operator console, keyboard menu, printed credentials or local display requirement. A physical monitor may show firmware or operating system boot text; that is not the operator interface.

- [First boot](admin-preview.html#setup): on a trusted, isolated management connection, require the installation-specific enrollment proof before exposing owner creation. The sample starts after this check. Do not offer first-visitor ownership on public WiFi. Confirm NIC roles, site defaults, and a non-billing reader test before enabling sales.
- [Normal boot](admin-preview.html#login): restore the saved configuration and reconcile sessions automatically. No admin login is needed to start service. A returning owner opens the management address and signs in; the box never launches a browser.
- [Dashboard](admin-preview.html): show service state, resources, sales and session counts. Keep management available on the trusted link if WAN or the reader is down. Report the fault there, protect existing balances and block unsafe insertions. Keep network changes, logs, updates and power controls inside authenticated web administration.
- Mockup fields are read-only samples. No credentials are collected and no hardware is probed.

## Operator workspace

Compact desktop sidebar and mobile drawer. One page title, connection status and relevant action per view. Use dense tables on desktop and a summary with expandable details on mobile. A blank chart must distinguish zero from missing samples.

Use the [admin menu map](admin-menus.md) as the only navigation specification. Do not render a station picker, station filter or Sub-Vendo menu on the base build. On paired installations use the same transaction and client views with station context.

**Live behavior:** update reader availability, customer state and dashboard measurements in place. Recheck the quote before opening a payment, not while coins are arriving. A published theme or rate change must not clear an active dialog. Keep receipts, correction reasons and sales filters available for operator review.

## Implementation rules

1. Serve independently addressable pages. Use React navigation in admin and progressive enhancement on the portal while preserving history, focus and back navigation. Do not recreate the whole dashboard on each event.
2. Limit each visible page to one authorized stream. A new snapshot replaces older revisions. Coalesce telemetry, never silently drop a financial outcome. Reconnect with backoff and jitter. When streaming fails, poll only the active view; stop background charts on hidden tabs.
3. Render the countdown locally from server time and a monotonic baseline. Resynchronize on tab return. Verify expiry with the server. Preserve dirty form fields when background data changes and prompt on revision conflicts.
4. Apply themes as validated data: bounded dimensions and file sizes, rasterized uploads, text labels, color tokens and allowed blocks. Default theme remains recoverable. Publish atomically; theme changes must not reset active payments. No third-party requests. For the [code editor](modules.md), accept only declarative allowlisted markup and styles inside a sandboxed preview; never execute uploaded templates.
5. Support keyboard navigation, visible focus, meaningful labels, reduced motion, screen-reader notices for confirmed changes and touch targets around 44 px. Avoid announcing every countdown tick. Sound is optional, never the sole signal.
6. Test first visit, captive browser dismissal, two tabs, slow responses, interrupted streams, cached assets after update, invalid themes and phone rotation. Proposed customer first-load budget: 150 KiB compressed excluding custom media. No admin assets on the customer route.

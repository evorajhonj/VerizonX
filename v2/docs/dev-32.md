# VerizonX v2 · dev.32

[Matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md) · [Previous](dev-31.md)

## Voucher issue and printing

Owners can choose readable alphanumerics, letters or hexadecimal suffixes. The optional prefix remains separate. A whole-peso face value from 0 to 100,000 is display metadata, not a payment. Zero omits the price. Issuing or redeeming a printed pass does not create a cash receipt.

New batches retain selection controls, CSV export and a QR print preview. Select all and clear selection operate only on the currently visible issue batch. Historical reprinting of secret codes is intentionally unavailable. The optional print layout uses up to four lines, each a strong, em or span tag with a six-digit hex color and a text alignment. Example:

```html
<strong style="color:#4924a9;text-align:center">{{heading}}</strong>
<span style="color:#30304b;text-align:left">{{minutes}} min · {{price}}</span>
<em style="color:#30304b;text-align:left">{{station}} · {{points}} points</em>
```

Batch and id placeholders are also supported. The browser renders validated elements and substitutes text only. The code, QR and expiry remain outside editable content. Saving a template stores the template in that browser, not the generated pass list. This is not a global template publishing service.

## Verification

- 63 all-feature and 60 default Rust tests, Clippy with warnings denied, TypeScript and Vite passed. Mocked Chromium exercised selection, layout rejection and print preview at 320, 360, 768 and 1280 px.
- Signed i686 and x86_64 app packages passed offline preflight. The app bundles do not replace the base image, kernel modules or startup scripts.
- The six VM-runner tests cover timing, missing evidence and fixture selection. Run `python tools/endurance_status.py artifacts/dev.29/soak.log` from v2 to inspect the latest attempt. The checker exits nonzero on incomplete, discontinuous or failed evidence. The original dev.29 process remains diagnostic only: a discontinuity occurred between checks 360 and 420. A new uninterrupted run is required.
- Guest tests use disconnected QEMU instances with disposable disks. The loaded test binary is not the running production gateway. Independent reruns passed 63/63 on both x86_64 and i686 (artifacts/dev.32/recheck64.log and recheck32.log). Guest test logs are separate from the long-running dev.29 test.

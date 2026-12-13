# Third-party notices

The GPL-3.0-only choice in this repository applies to the original VerizonX code. It does not relicense third-party material.

- **Inter** — Copyright 2016 The Inter Project Authors. The bundled web fonts are distributed with the [SIL Open Font License 1.1](portal/assets/OFL.txt).
- **Terminus Font** — Copyright (c) 2010 Dimitar Toshkov Zhekov, with Reserved Font Name "Terminus Font". The console font is the Lat15-Terminus20x10 build from console-setup. [Font notice and SIL OFL 1.1](openwrt_overlay/etc/veritonfi/Terminus-OFL.txt).
- **Dashboard design** — VerizonX adapts the SnowUI dashboard layout by ByeWind, [Dashboard UI Kit on Figma Community](https://www.figma.com/community/file/1210542873091115123). Changes include VerizonX branding, hotspot-specific controls and responsive layouts. [Figma Community licensing](https://help.figma.com/hc/en-us/articles/360042296374-Figma-Community-copyright-and-licensing) specifies [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) for free files. This repository does not distribute the original Figma file.
- **Go packages** — see [go.mod](go.mod) and [go.sum](go.sum). Third-party modules retain their own licenses. Use `go list -m all` to inventory the dependency versions used for a build.
- **Firmware** — [OpenWrt](https://openwrt.org/) ImageBuilder, Linux, GRUB, BusyBox and the selected packages have separate licenses. This source tree is not the full source distribution for all firmware packages. Before publishing images, collect the corresponding sources, patches, configuration and notices for the exact build.

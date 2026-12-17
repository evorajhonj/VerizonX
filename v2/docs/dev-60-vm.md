# dev.60 — VM follow-up

> Historical baseline. [Newer HTTPS, wireless startup and disk trials](dev-60-qualification.md) supersede the earlier transport and qualification limits.

All runs used disposable guests. No physical NIC, serial adapter, flash device or endurance workload. Local evidence in artifacts/dev.60. The original wired disk images were not modified by these tests.

## EFI

tools/boot_vm.py ran with no NIC and fresh writable variables per guest. Required both VX_EFI_OK and VX2_GATEWAY_BOOT_OK. x86_64 passed with OVMF_CODE_4M.fd (x86_64-efi.log). i686 fell into the shell with the 64-bit firmware, then passed with OVMF32_CODE_4M.fd (i686-efi32.log). Set OVMF to the matching firmware directory. These results cover startup and loopback API, not Secure Boot or recovery after an EFI update.

## Radio appliance variant

The wired image builder still rejected wireless APKs. No trust check was disabled and no rejected APK was added. A separate x86_64 Linux 6.8.0-155-generic VM variant uses Ubuntu APT packages. tools/radio_prepare.py checks the exact twelve-package set against APT SHA-256 records before extraction. See verified-radio.log. This is not a fix for the wired image builder or an i686 radio stack.

Run tools/radio_vm.py BASE --appliance GATEWAY OUTPUT with the all-feature x86_64 musl gateway, verified package tree and QEMU/SEABIOS environment. OUTPUT contains vmlinuz and two disposable initramfs files. Each embeds ephemeral test credentials, never real WiFi passwords. QEMU uses no NIC, direct kernel boot with vx_hwsim=1 and 512 MiB RAM. The image powers off after testing. Do not deploy it.

Four simulated radios: wlan0 serves the Rust customer portal to a client namespace on wlan1; wlan2 associates to the ISP namespace on wlan3. WPA2 and WPA3 runs each tested hidden SSID, portal HTML, admin path denial, access to the upstream HTTP origin and loss after origin shutdown. The VM-only portal requires simulated radios and disabled IPv4 forwarding. It does not test customer internet forwarding, live admin changes, a physical chipset or WAN recovery. Evidence: radio.log.

## Native ESP32

Espressif QEMU 9.2.2, no NIC. The original flash booted to the provisioning prompt (xt.log). A separate PlatformIO build with PLATFORMIO_BUILD_FLAGS=-DVX_QEMU_TRANSPORT and its own PLATFORMIO_BUILD_DIR substitutes a private UART for HTTP and the download stream. Distribution and signing tools reject the test transport marker. No production TLS behavior is exercised by that bridge.

Run tools/xtensa_test.py QEMU_XTENSA TEST_APP ESP32_ARTIFACTS GATEWAY. A disposable Rust gateway issues the invitation, accepts the station fingerprint, binds the rotated token and assigns the digest. The bridge serves the local signed package, not the gateway download route. The native code checks signature and hashes, writes the inactive emulated partition and restarts. Sequence 2 printed its version from the stock app after 997644 bytes transferred (xtensa.log). This does not prove physical connectivity, recovery after failed updates or a full HTTPS rollout.

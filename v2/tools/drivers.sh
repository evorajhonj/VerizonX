# x86 32/64-bit wired hotspot profile. Package IDs from each target's own feed.
drivers=(
  kmod-e100 kmod-e1000 kmod-e1000e kmod-igb kmod-igc kmod-ixgbe
  kmod-tg3 kmod-bnx2 kmod-alx kmod-atl1c kmod-atl1e kmod-atl2
  kmod-8139cp kmod-8139too kmod-r8125 kmod-r8126 kmod-r8127
  kmod-via-rhine kmod-via-velocity kmod-sky2 kmod-forcedeth kmod-pcnet32
  kmod-usb2 kmod-usb3 kmod-usb-ohci kmod-usb-uhci
  kmod-usb-net kmod-usb-net-asix kmod-usb-net-asix-ax88179
  kmod-usb-net-rtl8150 kmod-usb-net-rtl8152 kmod-usb-net-aqc111
  kmod-usb-net-cdc-ether kmod-usb-net-cdc-ncm kmod-usb-net-cdc-eem
  kmod-usb-net-rndis kmod-usb-net-lan78xx kmod-usb-net-smsc75xx
  kmod-usb-net-smsc95xx kmod-usb-net-dm9601-ether kmod-usb-net-sr9700
  kmod-usb-net-mcs7830 kmod-usb-net-pegasus
  kmod-usb-serial kmod-usb-serial-cp210x kmod-usb-serial-ch341
  kmod-usb-serial-ch348 kmod-usb-serial-ftdi kmod-usb-serial-pl2303 kmod-usb-acm
  kmod-sched-core kmod-sched-flower kmod-sched-act-police kmod-sched-cake
)
# Do not let two overlapping drivers compete for the same PCI device.
case "${VX_REALTEK:-r8169}" in
  r8169) drivers+=(kmod-r8169) ;;
  r8168) drivers+=(-kmod-r8169 kmod-r8168) ;;
  *) echo "Expected VX_REALTEK=r8169 or r8168" >&2; exit 2 ;;
esac

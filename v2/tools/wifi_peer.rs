// QEMU-only client/ISP fixture. Never shipped in the appliance image.
use std::{env, fs, os::{fd::AsRawFd, unix::process::CommandExt}, process::Command};
extern "C" {
    fn unshare(flags: i32) -> i32;
    fn setns(fd: i32, flags: i32) -> i32;
}
fn main() {
    assert_eq!(fs::read_to_string("/sys/block/sda/device/model").unwrap().trim(), "VX14-ROUTER");
    let mut args = env::args().skip(1);
    let pid: u32 = args.next().unwrap().parse().unwrap();
    const NET: i32 = 0x40000000;
    let rc = if pid == 0 {
        unsafe { unshare(NET) }
    } else {
        let file = fs::File::open(format!("/proc/{pid}/ns/net")).unwrap();
        unsafe { setns(file.as_raw_fd(), NET) }
    };
    assert_eq!(rc, 0, "{}", std::io::Error::last_os_error());
    panic!("{}", Command::new(args.next().unwrap()).args(args).exec());
}

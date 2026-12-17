"""Deterministic supervisor timer tests. No VM, network, or real sleep."""
from unittest.mock import patch
import unittest
import firmware_feed as feed


class Timer(unittest.TestCase):
    def test_waits_then_stops(self):
        with patch.object(feed, "check", side_effect=["deferred","unchanged","promoted"]) as check, \
                patch.object(feed.time, "sleep") as sleep:
            self.assertEqual(feed.scheduled(None,None,None,None,300),"promoted")
            self.assertEqual(check.call_count,3)
            self.assertEqual(sleep.call_count,2)

    def test_stops_on_failed_trial(self):
        with patch.object(feed,"check",return_value="retained"), patch.object(feed.time,"sleep") as sleep:
            self.assertEqual(feed.scheduled(None,None,None,None,300),"retained")
            sleep.assert_not_called()

    def test_short_interval(self):
        with self.assertRaises(ValueError):
            feed.scheduled(None,None,None,None,1)

    def test_release(self):
        name = "VerizonX-v2-i686-bios.vxf"
        self.assertEqual(feed.release_url("i686","bios"),feed.RELEASES+"latest/download/"+name)
        target = feed.RELEASES+"download/v2.0.1/"+name
        self.assertEqual(feed.redirect(target,name),target)
        cdn = "https://release-assets.githubusercontent.com/github-production-release-asset/123/xyz?token=abc"
        self.assertEqual(feed.redirect(cdn,name),cdn)
        for bad in [target.replace("evorajhonj","other"), target+"x", target.replace("https","http"),
                    cdn.replace(".com/",".com.evil/"),cdn.replace(".com/",".com@evil/")]:
            with self.assertRaises(ValueError):
                feed.redirect(bad,name)

    def test_invalid_url(self):
        for url in ["http://localhost/test", "https://a@localhost/test", "https://localhost/test?x"]:
            with self.assertRaises(ValueError):
                feed.download(url,None,None)


if __name__ == "__main__":
    unittest.main()

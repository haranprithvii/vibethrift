import unittest
from profile import ProfileStore


class ProfileCacheTest(unittest.TestCase):
    def test_profile_cache_refreshes_after_bio_update(self):
        store = ProfileStore()
        self.assertEqual(store.public_profile("maya")["bio"], "Builder")
        store.update_bio("maya", "Diffusion enthusiast")
        self.assertEqual(store.public_profile("maya")["bio"], "Diffusion enthusiast")


if __name__ == "__main__":
    unittest.main()

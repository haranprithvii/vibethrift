class ProfileStore:
    def __init__(self):
        self.records = {"maya": {"name": "Maya", "bio": "Builder"}}
        self.cache = {}

    def public_profile(self, username):
        if username not in self.cache:
            self.cache[username] = dict(self.records[username])
        return self.cache[username]

    def update_bio(self, username, bio):
        self.records[username]["bio"] = bio
        # BUG: public_profile continues to return the cached old bio.
        return self.records[username]

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  APPLE_MUSIC_FAVOURITES_TITLE,
  isFavouriteSongsPlaylist,
  mirrorTitleForPlaylist,
  mirrorTitleNeedsRename,
} from "@/lib/playlist-sync/mirror-name";

describe("Favourite Songs mirror title", () => {
  it("uses a distinctive kind or id before the name", () => {
    assert.equal(
      mirrorTitleForPlaylist({
        applePlaylistId: "p.loved",
        kind: "favorite-songs",
        name: "Morceaux favoris",
      }),
      APPLE_MUSIC_FAVOURITES_TITLE
    );
    assert.equal(
      isFavouriteSongsPlaylist({
        globalId: "pl.favourite-songs",
        kind: "playlist",
        name: "Songs I love",
      }),
      true
    );
    assert.equal(
      isFavouriteSongsPlaylist({
        applePlaylistId: "p.account",
        kind: "playlist",
        name: "Late night",
      }),
      false
    );
  });

  it("matches the English names and leaves every other title", () => {
    assert.equal(
      mirrorTitleForPlaylist({ kind: null, name: "Favourite Songs" }),
      "Apple Music Favourites"
    );
    assert.equal(
      mirrorTitleForPlaylist({ name: "  Favorite   Songs " }),
      "Apple Music Favourites"
    );
    assert.equal(
      mirrorTitleForPlaylist({ kind: "playlist", name: "My Favourite Songs" }),
      "My Favourite Songs"
    );
    assert.equal(mirrorTitleForPlaylist({ kind: "user", name: "Two" }), "Two");
    assert.equal(APPLE_MUSIC_FAVOURITES_TITLE, "Apple Music Favourites");
  });

  it("renames only an existing Favourite Songs mirror with another title", () => {
    assert.equal(
      mirrorTitleNeedsRename("Apple Music Favourites", "Favourite Songs"),
      true
    );
    assert.equal(
      mirrorTitleNeedsRename("Apple Music Favourites", "Favorite Songs"),
      true
    );
    assert.equal(
      mirrorTitleNeedsRename(
        "Apple Music Favourites",
        "Apple Music Favourites"
      ),
      false
    );
    assert.equal(mirrorTitleNeedsRename("Apple Music Favourites", null), false);
    assert.equal(mirrorTitleNeedsRename("Two", "Something else"), false);
  });
});

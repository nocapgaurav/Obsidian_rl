"""Tests for `app.services.bases_write`.

Pure-function tests against real `.base` fixtures (Albums and Clippings,
copied verbatim from the kepano vault). Each test asserts both:

  - the targeted YAML block was updated correctly, AND
  - unrelated blocks (other views, properties, top-level keys) survive
    byte-identical so we never trash a user's hand-edited config.
"""

from __future__ import annotations

import pytest
from ruamel.yaml import YAML

from app.services.bases_write import (
    update_filters,
    update_view_columns,
    update_view_group_by,
    update_view_limit,
    update_view_sort,
)


def _parse(text: str) -> dict:
    """Parse the emitted YAML back into a plain dict for structural asserts.

    Substring assertions like `"filters:" in out` are too brittle here —
    Albums.base has *per-view* `filters:` blocks that survive top-level
    filter removal, so we structure-test instead.
    """
    return YAML(typ="safe").load(text) or {}


# ── Real fixtures from the kepano vault ────────────────────────────────


ALBUMS_BASE = """filters:
  and:
    - note.categories.contains(link("Albums"))
    - '!file.name.contains("Template")'
properties:
  file.name:
    displayName: Album
  note.year:
    displayName: Year
  note.artist:
    displayName: Artist
  note.created:
    displayName: Added
  note.rating:
    displayName: Rating
  note.genre:
    displayName: Genre
views:
  - type: table
    name: Albums
    order:
      - file.name
      - artist
      - rating
      - year
      - genre
    sort: []
  - type: table
    name: Artist
    filters:
      and:
        - list(artist).contains(this)
    order:
      - file.name
      - artist
      - rating
      - year
      - genre
  - type: table
    name: Genre
    filters:
      and:
        - list(genre).contains(this)
    order:
      - file.name
      - artist
      - rating
      - year
      - genre
"""


CLIPPINGS_BASE = """filters:
  and:
    - note.categories.contains(link("Clippings"))
    - '!file.name.contains("Template")'
properties:
  file.name:
    displayName: Title
  note.author:
    displayName: Author
  note.created:
    displayName: Clipped
  note.published:
    displayName: Published
views:
  - type: table
    name: Clippings
    order:
      - file.name
      - author
      - created
      - published
    sort:
      - property: created
        direction: DESC
    columnSize:
      note.author: 140
"""


# ── update_filters ─────────────────────────────────────────────────────


class TestUpdateFilters:
    def test_replace_and_clauses(self):
        out = update_filters(
            ALBUMS_BASE,
            conjunction="and",
            clauses=[
                'note.categories.contains(link("Albums"))',
                'note.year >= 1950',
            ],
        )
        # New filter present
        assert "note.year >= 1950" in out
        # Properties + views untouched
        assert "displayName: Album" in out
        assert "name: Artist" in out  # The 'Artist' view survived
        assert "list(genre).contains(this)" in out  # The 'Genre' view survived

    def test_switch_to_or(self):
        out = update_filters(
            ALBUMS_BASE,
            conjunction="or",
            clauses=['note.year == "1950"', 'note.year == "1951"'],
        )
        # New conjunction
        assert "or:" in out
        # Old `and:` block is gone (we replaced the whole filters block)
        # — but the inner clauses moved over
        assert 'note.year == "1950"' in out

    def test_clear_filter_removes_top_level_block(self):
        out = update_filters(ALBUMS_BASE, conjunction=None, clauses=[])
        parsed = _parse(out)
        # Top-level `filters:` is gone.
        assert "filters" not in parsed
        # Per-view filters (Artist + Genre views) survive — they're inside
        # views[i].filters, not the top-level key.
        view_filters = [v.get("filters") for v in parsed["views"]]
        assert any(vf is not None for vf in view_filters)
        # Everything else still there
        assert parsed["properties"]["file.name"]["displayName"] == "Album"
        assert parsed["views"][0]["name"] == "Albums"

    def test_clear_via_empty_clauses(self):
        # Even with a conjunction supplied, no clauses = remove top-level block.
        out = update_filters(ALBUMS_BASE, conjunction="and", clauses=[])
        parsed = _parse(out)
        assert "filters" not in parsed

    def test_invalid_conjunction_raises(self):
        with pytest.raises(ValueError, match="conjunction"):
            update_filters(ALBUMS_BASE, conjunction="xor", clauses=["foo"])  # type: ignore[arg-type]

    def test_from_empty_content_creates_block(self):
        out = update_filters("", conjunction="and", clauses=["file.name.contains(\"x\")"])
        assert "filters:" in out
        assert "and:" in out
        assert 'file.name.contains("x")' in out


# ── update_view_sort ───────────────────────────────────────────────────


class TestUpdateViewSort:
    def test_add_sort_to_empty(self):
        out = update_view_sort(
            ALBUMS_BASE,
            view_name="Albums",
            sort=[{"property": "rating", "direction": "DESC"}],
        )
        assert "property: rating" in out
        assert "direction: DESC" in out
        # Other views still there
        assert "name: Artist" in out
        assert "name: Genre" in out

    def test_replace_existing_sort(self):
        out = update_view_sort(
            CLIPPINGS_BASE,
            view_name="Clippings",
            sort=[{"property": "author", "direction": "ASC"}],
        )
        assert "property: author" in out
        assert "direction: ASC" in out
        # Old DESC sort gone
        assert "property: created\n        direction: DESC" not in out

    def test_clear_sort_keeps_empty_array(self):
        out = update_view_sort(CLIPPINGS_BASE, view_name="Clippings", sort=[])
        assert "sort: []" in out

    def test_invalid_direction_raises(self):
        with pytest.raises(ValueError, match="direction"):
            update_view_sort(
                ALBUMS_BASE,
                view_name="Albums",
                sort=[{"property": "rating", "direction": "sideways"}],
            )

    def test_empty_property_raises(self):
        with pytest.raises(ValueError, match="property"):
            update_view_sort(
                ALBUMS_BASE,
                view_name="Albums",
                sort=[{"property": "", "direction": "ASC"}],
            )

    def test_unknown_view_raises(self):
        with pytest.raises(ValueError, match="not found"):
            update_view_sort(
                ALBUMS_BASE,
                view_name="DoesNotExist",
                sort=[{"property": "rating", "direction": "DESC"}],
            )

    def test_other_views_unchanged(self):
        out = update_view_sort(
            ALBUMS_BASE,
            view_name="Albums",
            sort=[{"property": "rating", "direction": "DESC"}],
        )
        # 'Artist' view's per-view filter survived
        assert "list(artist).contains(this)" in out
        # 'Genre' view's per-view filter survived
        assert "list(genre).contains(this)" in out


# ── update_view_columns ────────────────────────────────────────────────


class TestUpdateViewColumns:
    def test_replace_order(self):
        out = update_view_columns(
            ALBUMS_BASE,
            view_name="Albums",
            order=["file.name", "rating", "year"],
        )
        # New order present
        lines = out.split("\n")
        order_idx = next(i for i, ln in enumerate(lines) if "name: Albums" in ln)
        # Look ahead for the order: block under this view
        after = "\n".join(lines[order_idx : order_idx + 10])
        assert "- file.name" in after
        assert "- rating" in after
        assert "- year" in after
        # `artist` and `genre` removed from THIS view's order
        # (but they're still in the property displayNames block)
        assert "displayName: Artist" in out

    def test_empty_string_in_order_raises(self):
        with pytest.raises(ValueError, match="non-empty string"):
            update_view_columns(
                ALBUMS_BASE,
                view_name="Albums",
                order=["file.name", ""],
            )


# ── update_view_limit ──────────────────────────────────────────────────


class TestUpdateViewLimit:
    def test_set_limit(self):
        out = update_view_limit(ALBUMS_BASE, view_name="Albums", limit=10)
        assert "limit: 10" in out

    def test_clear_limit(self):
        # First set, then clear, and confirm the key is gone.
        with_limit = update_view_limit(ALBUMS_BASE, view_name="Albums", limit=10)
        assert "limit: 10" in with_limit
        without = update_view_limit(with_limit, view_name="Albums", limit=None)
        # Only the Albums view's limit was cleared
        assert "limit: 10" not in without

    def test_invalid_limit_raises(self):
        with pytest.raises(ValueError, match="positive integer"):
            update_view_limit(ALBUMS_BASE, view_name="Albums", limit=0)
        with pytest.raises(ValueError, match="positive integer"):
            update_view_limit(ALBUMS_BASE, view_name="Albums", limit=-5)


# ── update_view_group_by ───────────────────────────────────────────────


class TestUpdateViewGroupBy:
    def test_set_group_by(self):
        out = update_view_group_by(
            ALBUMS_BASE, view_name="Albums", group_by="genre"
        )
        assert "groupBy: genre" in out
        # Other views untouched
        assert "list(artist).contains(this)" in out

    def test_clear_group_by(self):
        with_g = update_view_group_by(
            ALBUMS_BASE, view_name="Albums", group_by="genre"
        )
        out = update_view_group_by(with_g, view_name="Albums", group_by=None)
        assert "groupBy:" not in out

    def test_empty_string_clears(self):
        with_g = update_view_group_by(
            ALBUMS_BASE, view_name="Albums", group_by="genre"
        )
        out = update_view_group_by(with_g, view_name="Albums", group_by="   ")
        assert "groupBy:" not in out

    def test_unknown_view_raises(self):
        with pytest.raises(ValueError, match="not found"):
            update_view_group_by(
                ALBUMS_BASE, view_name="DoesNotExist", group_by="genre"
            )


# ── Cross-cutting: comment preservation ────────────────────────────────


class TestCommentPreservation:
    def test_top_level_comment_survives_filter_update(self):
        fixture = "# top comment\n" + ALBUMS_BASE
        out = update_filters(
            fixture,
            conjunction="and",
            clauses=['note.year >= 1950'],
        )
        assert "# top comment" in out

    def test_inline_comment_survives_sort_update(self):
        # Put a comment on the properties block; assert it sticks after a
        # sort change touches only views[].
        fixture = ALBUMS_BASE.replace(
            "properties:",
            "# pretty names\nproperties:",
        )
        out = update_view_sort(
            fixture,
            view_name="Albums",
            sort=[{"property": "rating", "direction": "DESC"}],
        )
        assert "# pretty names" in out

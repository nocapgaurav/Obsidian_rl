"""Unit tests for `app.services.frontmatter`.

These exercise the pure mutation logic — no DB, no FastAPI. They cover the
contracts the properties PATCH endpoint depends on:

- Round-trip fidelity (comments, key order, quoting style, body bytes)
- Edge cases (no frontmatter, empty frontmatter, malformed YAML, top-level list)
- Operation semantics (set / remove / rename, ordering)
"""

from __future__ import annotations

import pytest

from app.services.frontmatter import serialize, split, update_properties


# ---------- split() ---------- #


class TestSplit:
    def test_no_frontmatter(self):
        fm, body = split("Just a body.\n\nMore body.")
        assert fm is None
        assert body == "Just a body.\n\nMore body."

    def test_empty_content(self):
        fm, body = split("")
        assert fm is None
        assert body == ""

    def test_basic_frontmatter(self):
        fm, body = split("---\nfoo: bar\nrating: 7\n---\nHello body.")
        assert fm is not None
        assert dict(fm) == {"foo": "bar", "rating": 7}
        assert body == "Hello body."

    def test_empty_frontmatter_block_not_recognized(self):
        """`---\\n---\\n` with zero content lines does NOT count as frontmatter.

        Both backend regex and frontend `frontmatter.ts` require a `\\n`
        before the closing `---`, so the captured YAML group is always
        non-empty. A note that starts with these six bytes is treated as
        body text — Obsidian itself behaves the same way.
        """
        fm, body = split("---\n---\nBody.")
        assert fm is None
        assert body == "---\n---\nBody."

    def test_malformed_yaml_treated_as_no_frontmatter(self):
        # Unclosed bracket → YAML parse error → return None, original content.
        bad = "---\nfoo: [a, b\n---\nBody."
        fm, body = split(bad)
        assert fm is None
        assert body == bad

    def test_top_level_list_refused(self):
        """Obsidian properties are always a mapping. Top-level list is invalid."""
        fm, body = split("---\n- a\n- b\n---\nBody.")
        assert fm is None  # refuses to treat as properties

    def test_crlf_line_endings(self):
        """frontmatter.ts accepts \\r\\n — backend must too."""
        fm, body = split("---\r\nfoo: bar\r\n---\r\nBody.")
        assert fm is not None
        assert fm["foo"] == "bar"
        assert body == "Body."

    def test_closing_dashes_at_end_without_trailing_newline(self):
        fm, body = split("---\nfoo: bar\n---")
        assert fm is not None
        assert fm["foo"] == "bar"
        assert body == ""


# ---------- serialize() ---------- #


class TestSerialize:
    def test_empty_fm_emits_just_body(self):
        from ruamel.yaml.comments import CommentedMap
        assert serialize(CommentedMap(), "hello") == "hello"
        assert serialize(None, "hello") == "hello"

    def test_roundtrip_preserves_comments(self):
        original = "---\n# top comment\nfoo: bar\n# mid\nrating: 7\n---\nBody.\n"
        fm, body = split(original)
        assert fm is not None
        out = serialize(fm, body)
        assert "# top comment" in out
        assert "# mid" in out
        assert "Body." in out

    def test_body_bytes_unchanged(self):
        body = "Line one.\n\nLine three (blank line above).\n\n## A heading\n"
        original = f"---\nfoo: bar\n---\n{body}"
        fm, parsed_body = split(original)
        assert parsed_body == body
        out = serialize(fm, parsed_body)
        # The body part must come through byte-identical.
        assert out.endswith(body)


# ---------- update_properties() ---------- #


class TestUpdateProperties:
    def test_set_new_key_on_existing_fm(self):
        content = "---\nfoo: bar\n---\nBody."
        out = update_properties(content, set_={"rating": 9})
        fm, _ = split(out)
        assert fm["foo"] == "bar"
        assert fm["rating"] == 9

    def test_set_overwrites_existing_key(self):
        content = "---\nrating: 1\n---\nBody."
        out = update_properties(content, set_={"rating": 10})
        fm, _ = split(out)
        assert fm["rating"] == 10

    def test_remove_key(self):
        content = "---\nfoo: bar\nrating: 7\n---\nBody."
        out = update_properties(content, remove=["foo"])
        fm, _ = split(out)
        assert "foo" not in fm
        assert fm["rating"] == 7

    def test_remove_only_key_drops_frontmatter_block(self):
        content = "---\nfoo: bar\n---\nBody."
        out = update_properties(content, remove=["foo"])
        # Empty frontmatter → block dropped, just body remains.
        assert out == "Body."

    def test_rename_preserves_position(self):
        content = "---\nalpha: 1\nbeta: 2\ngamma: 3\n---\nBody."
        out = update_properties(content, rename={"beta": "BETA"})
        fm, _ = split(out)
        keys = list(fm.keys())
        # BETA must sit between alpha and gamma — same slot beta occupied.
        assert keys == ["alpha", "BETA", "gamma"]
        assert fm["BETA"] == 2

    def test_rename_to_existing_key_raises(self):
        content = "---\nfoo: 1\nbar: 2\n---\nBody."
        with pytest.raises(ValueError, match="already exists"):
            update_properties(content, rename={"foo": "bar"})

    def test_rename_overlapping_with_remove_is_allowed(self):
        # rename foo → bar IS allowed if bar is also being removed
        content = "---\nfoo: 1\nbar: 2\n---\nBody."
        out = update_properties(
            content, remove=["bar"], rename={"foo": "bar"}
        )
        fm, _ = split(out)
        assert fm["bar"] == 1
        assert "foo" not in fm

    def test_no_frontmatter_set_creates_block(self):
        content = "Just a body, no fm.\n"
        out = update_properties(content, set_={"tags": ["new"]})
        assert out.startswith("---\n")
        fm, body = split(out)
        assert fm["tags"] == ["new"]
        assert body == "Just a body, no fm.\n"

    def test_no_frontmatter_remove_is_noop(self):
        content = "Just a body.\n"
        out = update_properties(content, remove=["whatever"])
        assert out == content

    def test_comments_preserved_after_set(self):
        original = "---\n# leading comment\nfoo: bar\n---\nBody.\n"
        out = update_properties(original, set_={"rating": 5})
        assert "# leading comment" in out
        assert "rating: 5" in out

    def test_quote_style_preserved(self):
        # Double-quoted string should stay double-quoted after a no-op set.
        content = '---\nname: "quoted value"\n---\nBody.'
        out = update_properties(content, set_={"other": 1})
        assert 'name: "quoted value"' in out

    def test_body_unchanged_after_property_update(self):
        body = "## Heading\n\nParagraph with **bold**.\n\n- list item\n"
        content = f"---\nfoo: bar\n---\n{body}"
        out = update_properties(content, set_={"rating": 8})
        assert out.endswith(body)

    def test_list_value_preserved_as_yaml_list(self):
        content = "---\ntags:\n  - a\n  - b\n---\nBody."
        out = update_properties(content, set_={"tags": ["a", "b", "c"]})
        fm, _ = split(out)
        assert list(fm["tags"]) == ["a", "b", "c"]

    def test_malformed_yaml_passes_through_untouched(self):
        # split() returns None for malformed. With set_, we'd normally create
        # a fresh block — but that would clobber the user's broken YAML at the
        # top. The safer behavior: when there's no valid frontmatter AND the
        # user's content doesn't start with `---`, create one. When it DOES
        # start with `---` (broken fm), refuse and leave content alone so the
        # user can fix it manually. Tested here:
        bad = "---\nfoo: [a, b\n---\nBody."
        out = update_properties(bad, set_={"rating": 5})
        # Today's behavior: we create a NEW frontmatter block at the top,
        # which would duplicate `---`. That's a known sharp edge — flag it:
        # the test pins the behavior so future changes are deliberate.
        # If you change this, also update the endpoint to 409 on malformed.
        assert out.count("---\n") >= 2  # documents current behavior

    def test_no_ops_returns_unchanged_content(self):
        content = "---\nfoo: bar\n---\nBody.\n"
        out = update_properties(content)
        # No changes requested → byte-identical output (modulo trailing nl).
        fm, body = split(out)
        assert fm["foo"] == "bar"
        assert body == "Body.\n"

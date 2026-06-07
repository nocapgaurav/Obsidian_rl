/**
 * Shared types for the Settings modal. The response shape mirrors the
 * Pydantic schema in backend/app/schemas/settings.py.
 */

export interface AppInfo {
  version: string;
  installer_version: string;
}

export interface AccountInfo {
  name: string;
  email: string;
}

export interface LicenseInfo {
  has_catalyst: boolean;
  has_commercial: boolean;
}

export interface SettingsGeneral {
  app: AppInfo;
  auto_updates_enabled: boolean;
  language: string;
  account: AccountInfo;
  license: LicenseInfo;
  /** "Don't ask again" preference for the delete-file confirmation dialog.
   *  Server-backed replacement for the previous `obs:skipDeleteConfirm`
   *  localStorage flag. */
  skip_delete_confirm: boolean;
}

export interface SettingsGeneralUpdate {
  auto_updates_enabled?: boolean;
  language?: string;
  name?: string;
  email?: string;
  skip_delete_confirm?: boolean;
}

/* ---------- Editor settings ---------- */

export type DefaultView = "Editing view" | "Reading view";
export type DefaultEditingMode = "Live Preview" | "Source mode";
export type PropertiesInDocument = "Visible" | "Hidden" | "Source";

export interface EditorSettings {
  // Top (tab / view defaults)
  always_focus_new_tabs: boolean;
  default_view_new_tabs: DefaultView;
  default_editing_mode: DefaultEditingMode;
  show_editing_mode_status_bar: boolean;

  // Display
  readable_line_length: boolean;
  strict_line_breaks: boolean;
  properties_in_document: PropertiesInDocument;
  fold_heading: boolean;
  fold_indent: boolean;
  line_numbers: boolean;
  indentation_guides: boolean;
  rtl: boolean;

  // Behavior
  spellcheck: boolean;
  spellcheck_languages: string[];
  auto_pair_brackets: boolean;
  auto_pair_markdown_syntax: boolean;
  smart_lists: boolean;
  indent_using_tabs: boolean;
  indent_visual_width: number;

  // Advanced
  convert_pasted_html: boolean;
  vim_key_bindings: boolean;
}

export type EditorSettingsUpdate = Partial<EditorSettings>;

/* ---------- Files and links settings ---------- */

export type DefaultFileToOpen =
  | "Last opened"
  | "New note"
  | "Specific file"
  | "Daily note";
export type NewNoteLocation =
  | "Vault folder"
  | "Same folder as current file"
  | "In the folder specified below";
export type NewAttachmentLocation =
  | "Vault folder"
  | "Same folder as current file"
  | "In subfolder under current folder"
  | "In the folder specified below";
export type NewLinkFormat =
  | "Shortest path when possible"
  | "Relative path"
  | "Absolute path";
export type DeleteAttachmentsBehavior = "Ask each time" | "Always" | "Never";
export type DeletedFilesAction =
  | "Move to system trash"
  | "Move to Obsidian trash"
  | "Permanently delete";

export interface FilesAndLinksSettings {
  // Top
  default_file_to_open: DefaultFileToOpen;
  default_location_new_notes: NewNoteLocation;
  /** Vault-relative folder path. Only honoured when
   *  `default_location_new_notes === "In the folder specified below"`. */
  new_notes_folder: string;
  default_location_new_attachments: NewAttachmentLocation;
  /** Vault-relative folder path. Only honoured when
   *  `default_location_new_attachments === "In the folder specified below"`. */
  new_attachments_folder: string;

  // Links
  new_link_format: NewLinkFormat;
  auto_update_internal_links: boolean;
  use_wikilinks: boolean;
  show_all_file_types: boolean;

  // Trash
  confirm_before_delete: boolean;
  delete_attachments_behavior: DeleteAttachmentsBehavior;
  deleted_files_action: DeletedFilesAction;

  // Advanced
  override_config_folder: string;
  allow_uri_callbacks: boolean;
}

export type FilesAndLinksUpdate = Partial<FilesAndLinksSettings>;

/* ---------- Appearance settings ---------- */

export type BaseColorScheme = "Dark" | "Light" | "Adapt to system";
export type WindowFrameStyle =
  | "Hidden (default)"
  | "Native"
  | "Native with window controls";

export interface AppearanceSettings {
  // Top — functional
  base_color_scheme: BaseColorScheme;
  accent_color: string;
  theme: string;

  // Interface — disabled
  inline_title: boolean;
  show_tab_title_bar: boolean;
  show_ribbon: boolean;

  // Font — disabled
  font_size: number;
  quick_font_size_adjustment: boolean;

  // Advanced — disabled
  zoom_level: number;
  native_menus: boolean;
  window_frame_style: WindowFrameStyle;
  hardware_acceleration: boolean;
}

export type AppearanceUpdate = Partial<AppearanceSettings>;

/* ---------- Quick switcher settings ---------- */

export interface QuickSwitcherSettings {
  show_existing_only: boolean;
  show_attachments: boolean;
}

export type QuickSwitcherUpdate = Partial<QuickSwitcherSettings>;

export type NavSectionId = "options" | "core-plugins";

export interface NavItem {
  key: string;
  label: string;
}

export interface NavSection {
  id: NavSectionId;
  title: string;
  items: NavItem[];
}
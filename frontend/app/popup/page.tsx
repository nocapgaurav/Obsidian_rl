import { NotePopup } from "@/components/ObsidianApp/NotePopup";

// Route consumed by the tab context menu's "Open in new window" /
// "Move to new window" — chrome-free, single-editor view of one vault item.
export default function PopupPage() {
  return <NotePopup />;
}

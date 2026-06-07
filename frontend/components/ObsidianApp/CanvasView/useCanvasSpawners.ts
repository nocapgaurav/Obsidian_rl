"use client";

import { useCallback } from "react";
import { newId, type CanvasDoc, type CanvasNode } from "./types";

const DEFAULT_TEXT_W = 250;
const DEFAULT_TEXT_H = 60;
const DEFAULT_EMBED_W = 400;
const DEFAULT_EMBED_H = 200;
const DEFAULT_GROUP_W = 400;
const DEFAULT_GROUP_H = 300;

type Args = {
  updateDoc: (next: CanvasDoc | ((prev: CanvasDoc) => CanvasDoc)) => void;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  setSelectedEdge: React.Dispatch<React.SetStateAction<string | null>>;
  setEditingId: React.Dispatch<React.SetStateAction<string | null>>;
};

export type SpawnAPI = {
  addTextCard: (wx: number, wy: number, focus: boolean) => string;
  addFileCard: (wx: number, wy: number, file?: string) => string;
  addLinkCard: (wx: number, wy: number, url?: string) => string;
  addGroup: (wx: number, wy: number) => string;
};

// Node spawners — all share the same select-and-deselect-edge tail, so
// the boilerplate lives once in `spawnNode` and each helper just
// describes the geometry / fields unique to its kind.
export function useCanvasSpawners({
  updateDoc,
  setSelected,
  setSelectedEdge,
  setEditingId,
}: Args): SpawnAPI {
  const spawnNode = useCallback(
    (build: (id: string) => CanvasNode): string => {
      const id = newId();
      const node = build(id);
      updateDoc((d) => ({ ...d, nodes: [...d.nodes, node] }));
      setSelected(new Set([id]));
      setSelectedEdge(null);
      return id;
    },
    [updateDoc, setSelected, setSelectedEdge],
  );

  const addTextCard = useCallback(
    (wx: number, wy: number, focus: boolean): string => {
      const id = spawnNode((id) => ({
        id,
        type: "text",
        x: wx - DEFAULT_TEXT_W / 2,
        y: wy - DEFAULT_TEXT_H / 2,
        width: DEFAULT_TEXT_W,
        height: DEFAULT_TEXT_H,
        text: "",
      }));
      if (focus) setEditingId(id);
      return id;
    },
    [spawnNode, setEditingId],
  );

  const addFileCard = useCallback(
    (wx: number, wy: number, file = ""): string =>
      spawnNode((id) => ({
        id,
        type: "file",
        x: wx - DEFAULT_EMBED_W / 2,
        y: wy - DEFAULT_EMBED_H / 2,
        width: DEFAULT_EMBED_W,
        height: DEFAULT_EMBED_H,
        file,
      })),
    [spawnNode],
  );

  const addLinkCard = useCallback(
    (wx: number, wy: number, url = ""): string =>
      spawnNode((id) => ({
        id,
        type: "link",
        x: wx - DEFAULT_EMBED_W / 2,
        y: wy - DEFAULT_EMBED_H / 2,
        width: DEFAULT_EMBED_W,
        height: DEFAULT_EMBED_H,
        url,
      })),
    [spawnNode],
  );

  const addGroup = useCallback(
    (wx: number, wy: number): string =>
      spawnNode((id) => ({
        id,
        type: "group",
        x: wx - DEFAULT_GROUP_W / 2,
        y: wy - DEFAULT_GROUP_H / 2,
        width: DEFAULT_GROUP_W,
        height: DEFAULT_GROUP_H,
        label: "Group",
      })),
    [spawnNode],
  );

  return { addTextCard, addFileCard, addLinkCard, addGroup };
}

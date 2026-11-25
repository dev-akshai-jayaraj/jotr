import { invoke } from "@tauri-apps/api/core";
import type { Tag, TagWithCount } from "../types";

export const tagService = {
  list: () => invoke<TagWithCount[]>("list_tags"),
  create: (name: string, color: string) => invoke<Tag>("create_tag", { name, color }),
  update: (id: string, name: string, color: string) => invoke<Tag>("update_tag", { id, name, color }),
  remove: (id: string) => invoke<void>("delete_tag", { id }),
};

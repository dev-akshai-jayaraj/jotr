import { useCallback, useEffect, useState } from "react";
import { tagService } from "../services/tagService";
import { errorMessage } from "../services/settingsService";
import type { TagWithCount } from "../types";
import { useRefreshOnShow } from "./useRefreshOnShow";
import { useTauriEvent } from "./useTauriEvent";

export function useTags() {
  const [tags, setTags] = useState<TagWithCount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      setTags(await tagService.list());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);
  useTauriEvent("tags-changed", () => void reload());
  useRefreshOnShow(() => void reload());

  return { tags, error, loaded, reload };
}

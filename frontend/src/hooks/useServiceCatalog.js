import { useEffect, useMemo, useState } from "react";
import { getServiceCatalog } from "../utils/api";

// Loads the category → service catalog from the API when a form mounts, so changes made on the
// backend show up without a code change. Forms opened within a minute share one request
// (getServiceCatalog in utils/api.js); adding a category or service loads it fresh.
export default function useServiceCatalog() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getServiceCatalog()
      .then((items) => { if (active) setRows(Array.isArray(items) ? items : []); })
      .catch(() => { if (active) setError("Categories and services could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const byCategory = useMemo(() => {
    const map = new Map();
    for (const { category, service_name: service } of rows) {
      if (!category || !service) continue;
      if (!map.has(category)) map.set(category, []);
      if (!map.get(category).includes(service)) map.get(category).push(service);
    }
    return map;
  }, [rows]);

  return {
    loading,
    error,
    categories: [...byCategory.keys()],
    servicesFor: (category) => byCategory.get(category) ?? [],
  };
}

import { useCallback, useEffect, useState } from "react";
import { BriefcaseBusiness, CheckCircle2, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { fetchTrashItems, restoreTrashItem } from "../SideBar/SubSideBar/Projects/projectsApi";
import "./TrashPage.css";

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : date.toLocaleString();
};

const getTitle = (item) =>
  item.kind === "project"
    ? item.name || item.key || "Untitled project"
    : item.title || item.task_key || "Untitled task";

const getIdentifier = (item) =>
  item.kind === "project"
    ? item.key || item.id
    : item.task_key || item.id;

const TrashPage = () => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [restoringId, setRestoringId] = useState("");
  const [error, setError] = useState("");

  const loadItems = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      setItems(await fetchTrashItems());
    } catch (loadError) {
      setError(
        loadError.response?.data?.detail ||
          "Trash could not be loaded. Please try again."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchTrashItems()
      .then((loadedItems) => {
        if (active) setItems(loadedItems);
      })
      .catch((loadError) => {
        if (active) {
          setError(
            loadError.response?.data?.detail ||
              "Trash could not be loaded. Please try again."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleRestore = async (item) => {
    const itemKey = `${item.kind}-${item.source || ""}-${item.id}`;
    setRestoringId(itemKey);
    setError("");
    try {
      await restoreTrashItem(item);
      setItems((current) =>
        current.filter(
          (entry) =>
            `${entry.kind}-${entry.source || ""}-${entry.id}` !== itemKey
        )
      );
    } catch (restoreError) {
      setError(
        restoreError.response?.data?.detail ||
          "This item could not be restored. Refresh and try again."
      );
    } finally {
      setRestoringId("");
    }
  };

  return (
    <main className="trash-page">
      <header className="trash-page-header">
        <div>
          <p className="trash-page-eyebrow">WORKSPACE</p>
          <h1>Trash</h1>
          <p>Deleted projects and tasks are permanently removed after 30 days.</p>
        </div>
        <button
          type="button"
          className="trash-refresh-button"
          onClick={() => loadItems(true)}
          disabled={loading || refreshing}
        >
          <RefreshCw
            size={16}
            className={refreshing ? "trash-refresh-spin" : ""}
            aria-hidden="true"
          />
          Refresh
        </button>
      </header>

      {error && <div className="trash-error" role="alert">{error}</div>}

      {loading ? (
        <div className="trash-empty-state" role="status">Loading Trash…</div>
      ) : items.length === 0 ? (
        <div className="trash-empty-state">
          <Trash2 size={26} aria-hidden="true" />
          <strong>Trash is empty</strong>
          <span>Deleted projects and tasks will appear here.</span>
        </div>
      ) : (
        <div className="trash-list">
          {items.map((item) => {
            const itemKey = `${item.kind}-${item.source || ""}-${item.id}`;
            const isProject = item.kind === "project";
            return (
              <article className="trash-item" key={itemKey}>
                <span className="trash-item-icon">
                  {isProject ? (
                    <BriefcaseBusiness size={19} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={19} aria-hidden="true" />
                  )}
                </span>
                <div className="trash-item-content">
                  <div className="trash-item-title-row">
                    <h2>{getTitle(item)}</h2>
                    <span className="trash-item-type">
                      {isProject ? "Project" : "Task"}
                    </span>
                  </div>
                  <p>
                    {getIdentifier(item)}
                    {!isProject && item.source ? ` · ${item.source.replace("_", " ")}` : ""}
                  </p>
                  <div className="trash-item-dates">
                    <span>Deleted {formatDate(item.deleted_at)}</span>
                    <span>Expires {formatDate(item.expires_at)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="trash-restore-button"
                  onClick={() => handleRestore(item)}
                  disabled={restoringId === itemKey}
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  {restoringId === itemKey ? "Restoring…" : "Restore"}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
};

export default TrashPage;

import { useEffect, useRef, useState } from "react";
import {
  Home,
  Bell,
  CheckCircle,
  Briefcase,
  FolderKanban,
  Trash2,
} from "lucide-react";
import SubSidebarAurora from "../../Common/SubSidebarAurora";
import "./worksidebar.css";

const clampSidebarWidth = (width) => Math.min(360, Math.max(190, width));

const SubSidebar = ({
  activeMenu = "tasks",
  onMenuSelect,
  currentUser,
  sidebarWidth = 240,
  onSidebarWidthChange,
}) => {
  const [isResizing, setIsResizing] = useState(false);
  const resizeStart = useRef(null);

  useEffect(() => {
    if (!isResizing) return undefined;
    const handlePointerMove = (event) => {
      if (!resizeStart.current) return;
      onSidebarWidthChange?.(
        clampSidebarWidth(resizeStart.current.width + event.clientX - resizeStart.current.x)
      );
    };
    const handlePointerUp = () => setIsResizing(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [isResizing, onSidebarWidthChange]);

  const allSubMenu = [
    {
      id: "home",
      label: "Home",
      icon: <Home size={20} />,
    },

    {
      id: "inbox",
      label: "Inbox",
      icon: <Bell size={20} />,
    },

    {
      id: "tasks",
      label: "My tasks",
      icon: <CheckCircle size={20} />,
    },

    {
      id: "projects",
      label: "Projects",
      icon: <FolderKanban size={20} />,
    },

    {
      id: "portfolios",
      label: "Portfolios",
      icon: <Briefcase size={20} />,
    },
  ];
  const subMenu = currentUser?.role === "team_lead"
    ? [
        ...allSubMenu,
        { id: "trash", label: "Trash", icon: <Trash2 size={20} /> },
      ]
    : allSubMenu;

  return (
    <aside className={`sub-sidebar ${isResizing ? "sub-sidebar-resizing" : ""}`}>
      {/* Section Title */}
      <div className="sub-title">
        <span>Work</span>
      </div>

      {/* Menu */}
      <nav className="sub-menu">
        {subMenu.map((item) => (
          <button
            key={item.id}
            className={`sub-menu-item ${activeMenu === item.id ? "selected" : ""
              }`}
            onClick={() => onMenuSelect(item.id)}
            onMouseEnter={() => {
              if (item.id === "tasks") {
                import("../../SubSideBar/MyTasks/MyTasksScreen");
                import("../../SubSideBar/MyTasks/Backlog/Backlog");
              }
              if (item.id === "projects") {
                import("../../SubSideBar/Projects/projects");
                import("../../SubSideBar/Projects/ProjectDetails");
              }
            }}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <SubSidebarAurora />
      <div
        className="sub-sidebar-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Work sidebar"
        aria-valuemin={190}
        aria-valuemax={360}
        aria-valuenow={Math.round(sidebarWidth)}
        tabIndex={0}
        onPointerDown={(event) => {
          event.preventDefault();
          resizeStart.current = { x: event.clientX, width: sidebarWidth };
          setIsResizing(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            onSidebarWidthChange?.(clampSidebarWidth(sidebarWidth - 12));
          }
          if (event.key === "ArrowRight") {
            onSidebarWidthChange?.(clampSidebarWidth(sidebarWidth + 12));
          }
        }}
      />
    </aside>
  );
};

export default SubSidebar;

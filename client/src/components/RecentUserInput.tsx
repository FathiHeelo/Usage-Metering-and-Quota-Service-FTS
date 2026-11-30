import {
  ChevronDown,
} from "lucide-react";
import { useId, useState } from "react";
import type { KnownUser } from "../types";
import { MAX_RECENT_USERS } from "../hooks/useRecentUsers";

export function RecentUserInput({
  value,
  onChange,
  knownUsers,
  placeholder,
  onSelect,
  onBlur,
}: {
  value: string;
  onChange: (value: string) => void;
  knownUsers: KnownUser[];
  placeholder?: string;
  onSelect?: (value: string) => void;
  onBlur?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const recentUsers = knownUsers.slice(0, MAX_RECENT_USERS);

  function selectUser(externalUserId: string) {
    onChange(externalUserId);
    setOpen(false);
    onSelect?.(externalUserId);
  }

  return (
    <div
      className="recent-user-picker"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
          onBlur?.();
        }
      }}
    >
      <div className="recent-user-input">
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
            }
            if (event.key === "Escape") setOpen(false);
          }}
          placeholder={placeholder}
          role="combobox"
          aria-autocomplete="none"
          aria-controls={listId}
          aria-expanded={open}
        />
        <button
          type="button"
          className="recent-user-toggle"
          aria-label="Show recent users"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <ChevronDown size={17} />
        </button>
      </div>
      {open && (
        <div className="recent-user-menu" id={listId} role="listbox" aria-label="Recent users">
          {recentUsers.length ? recentUsers.map((user) => (
            <button
              type="button"
              className="recent-user-option"
              key={user.externalUserId}
              role="option"
              aria-selected={user.externalUserId === value}
              onClick={() => selectUser(user.externalUserId)}
            >
              <strong>{user.externalUserId}</strong>
              {user.plan && <small>{user.plan.name}</small>}
            </button>
          )) : <span className="recent-user-empty">No recent users yet</span>}
        </div>
      )}
    </div>
  );
}

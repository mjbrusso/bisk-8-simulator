import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import RegisterFile from "../../models/registerFile";
import styles from "./MemoryTable.module.css"
import Memory, { MEMORY_WORD_BITS, MEMORY_WORD_MASK } from "../../models/memory";
import { computeFreezeCapacity, type FreezeCapacity } from "./freezeUtils";

enum Column {
  binary,
  hexa,
}

interface MemoryTableProps {
  memory: Memory;
  setMemory: (memory: Memory) => void;
  file: RegisterFile;
  isInteractionDisabled: boolean;
  setCurrentField: React.Dispatch<React.SetStateAction<number | undefined>>;
  onManualMemoryChange: (memory: Memory) => void;
}

function MemoryTable({
  memory,
  setMemory,
  file,
  isInteractionDisabled,
  setCurrentField,
  onManualMemoryChange,
}: MemoryTableProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuOriginRef = useRef<HTMLButtonElement | null>(null);
  const [frozenFromIndex, setFrozenFromIndex] = useState<number | null>(null);
  const [freezeCapacity, setFreezeCapacity] = useState<FreezeCapacity>({
    n: 0,
    maxFrozen: 0,
    firstEnabledIndex: memory.data.length,
  });
  const [openMenuIndex, setOpenMenuIndex] = useState<number | null>(null);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  // Trata mudanças na tabela de memória
  function onDataTableChange(column: Column, address: number, value: string) {
    if (isInteractionDisabled) return;

    const maxValue = MEMORY_WORD_MASK;
    switch (column) {
      case Column.binary:
        if (!/^[01]/.test(value)) return;
        else if (parseInt(value, 2) > maxValue) return;
        break;
      case Column.hexa:
        if (!/^[0-9A-Fa-f]/.test(value)) return;
        else if (parseInt(value, 16) > maxValue) return;
        break;
    }

    const newValue =
      column === Column.binary ? parseInt(value, 2) : parseInt(value, 16);
    const changed = memory.data[address] !== newValue;

    memory.data = memory.data.map((memoryValue, index) => {
      return index === address
        ? newValue
        : memoryValue;
    });

    setMemory(memory);
    if (changed) onManualMemoryChange(memory);

    // Atualiza campo atual
    setCurrentField(
      column === Column.binary ? parseInt(value, 2) : parseInt(value, 16)
    );
  }

  function writeWord(address: number, value: number) {
    setDrafts((current) => {
      const next = { ...current };
      delete next[`${address}:binary`];
      delete next[`${address}:hexa`];
      return next;
    });
    onDataTableChange(Column.binary, address, value.toString(2).padStart(MEMORY_WORD_BITS, "0"));
  }

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    column: Column,
    address: number
  ) => {
    const key = `${address}:${column === Column.binary ? "binary" : "hexa"}`;
    setDrafts((current) => ({ ...current, [key]: e.target.value }));
    onDataTableChange(column, address, e.target.value);
  };

  const clearDraft = (column: Column, address: number) => {
    const key = `${address}:${column === Column.binary ? "binary" : "hexa"}`;
    setDrafts((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const handleFocus = (event: React.FocusEvent<HTMLInputElement>, value: number) => {
    event.currentTarget.select();
    setCurrentField(value);
  };

  const handleFrozenRowTab = (event: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (!event.currentTarget.classList.contains(styles.frozen)) return;

    if (event.key === "Tab") {
      const frozenFocusables = Array.from(
        tableRef.current?.querySelectorAll<HTMLElement>(
          `.${styles.frozen} button:not(:disabled), .${styles.frozen} input:not(:disabled)`
        ) ?? []
      );
      const currentIndex = frozenFocusables.indexOf(event.target as HTMLElement);
      const nextIndex = currentIndex + (event.shiftKey ? -1 : 1);
      const nextElement = frozenFocusables[nextIndex];

      if (currentIndex !== -1 && nextElement) {
        event.preventDefault();
        nextElement.focus({ preventScroll: true });
      } else {
        return;
      }
    }

    const container = scrollRef.current;
    if (!container) return;
    const scrollTop = container.scrollTop;
    requestAnimationFrame(() => {
      if (container.isConnected && container.scrollTop !== scrollTop) {
        container.scrollTop = scrollTop;
      }
    });
  };

  const currentRowRef = useRef<HTMLTableRowElement | null>(null);

  const scrollToRow = () => {
    if (currentRowRef.current) {
      currentRowRef.current.scrollIntoView({
        behavior: "instant",
        block: "nearest",
      });
    }
  };

  useEffect(() => {
    scrollToRow();
  }, [file]);

  const openRowMenu = (index: number, origin: HTMLButtonElement) => {
    if (isInteractionDisabled) return;

    menuOriginRef.current = origin;
    setOpenMenuIndex(index);
  };

  useEffect(() => {
    if (isInteractionDisabled) setOpenMenuIndex(null);
  }, [isInteractionDisabled]);

  const closeMenu = (restoreFocus = false) => {
    setOpenMenuIndex(null);
    if (restoreFocus) menuOriginRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (openMenuIndex === null || !menuOriginRef.current) return;
    const rect = menuOriginRef.current.getBoundingClientRect();
    const menuWidth = 220;
    const menuHeight = 82;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, viewportWidth - menuWidth - 8)
    );
    const below = rect.bottom + 8;
    const top = below + menuHeight <= viewportHeight - 8
      ? below
      : Math.max(8, rect.top - menuHeight - 8);
    setMenuPosition({ top, left });
  }, [openMenuIndex]);

  useEffect(() => {
    if (openMenuIndex === null) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !menuOriginRef.current?.contains(target)) {
        closeMenu();
      }
    };
    const container = scrollRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    };
    const closeOnViewportChange = () => closeMenu();
    const closeOnScroll = () => closeMenu();

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", closeOnViewportChange);
    container?.addEventListener("scroll", closeOnScroll);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", closeOnViewportChange);
      container?.removeEventListener("scroll", closeOnScroll);
    };
  }, [openMenuIndex]);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? []
    );
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const next = current === -1 ? 0 : (current + direction + items.length) % items.length;
      items[next].focus();
    }
  };

  useEffect(() => {
    if (openMenuIndex === null) return;
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)'
    );
    items?.[0]?.focus();
  }, [openMenuIndex]);

  useLayoutEffect(() => {
    const container = scrollRef.current;
    const table = tableRef.current;
    if (!container || !table) return;

    const recalculate = () => {
      const headerHeight = table.tHead?.getBoundingClientRect().height ?? 0;
      const firstRow = rowRefs.current.find((row) => row !== null);
      const rowHeight = firstRow?.getBoundingClientRect().height ?? 0;
      const capacity = computeFreezeCapacity({
        totalRows: memory.data.length,
        bodyHeight: container.clientHeight,
        headerHeight,
        rowHeight,
      });
      setFreezeCapacity(capacity);
      if (frozenFromIndex !== null && frozenFromIndex < capacity.firstEnabledIndex) {
        setFrozenFromIndex(null);
      }

      let offset = 0;
      rowRefs.current.forEach((row) => {
        if (!row) return;
        row.classList.remove(styles.frozen);
        row.classList.remove(styles.frozenFirst);
        for (const cell of Array.from(row.cells)) {
          cell.style.bottom = "";
        }
      });

      if (frozenFromIndex !== null) {
        for (let i = rowRefs.current.length - 1; i >= frozenFromIndex; i--) {
          const row = rowRefs.current[i];
          if (!row) continue;
          row.classList.add(styles.frozen);
          for (const cell of Array.from(row.cells)) {
            cell.style.bottom = `${offset}px`;
          }
          offset += row.offsetHeight;
        }
        rowRefs.current[frozenFromIndex]?.classList.add(styles.frozenFirst);
      }

      container.style.scrollPaddingBottom = frozenFromIndex === null ? "0px" : `${offset}px`;
    };

    recalculate();
    const observer = new ResizeObserver(recalculate);
    observer.observe(container);
    Array.from(table.tBodies).forEach((tbody) => observer.observe(tbody));
    rowRefs.current.forEach((row) => row && observer.observe(row));
    return () => observer.disconnect();
  }, [frozenFromIndex, memory.data.length]);

  return (
    <>
      <div className={styles.memoryScroll} ref={scrollRef}>
        <table className={styles.memorytable} ref={tableRef}>
          <caption>Memória</caption>
          <thead>
            <tr>
              <th className={styles.menuColumn} aria-label="Ações"></th>
              <th>End</th>
              <th>Bin</th>
              <th>Hex</th>
            </tr>
          </thead>
          <tbody>
            {memory.data.map((row, index) => (
              <tr
                onKeyDown={handleFrozenRowTab}
                ref={(element) => {
                  rowRefs.current[index] = element;
                  if (index === file.registers["PC"].value) {
                    currentRowRef.current = element;
                  }
                }}
                key={"memory" + index}
                className={[
                  file.registers["PC"].value === index ? styles.currentRow : "",
                  frozenFromIndex === index ? styles.frozenFirst : "",
                ].filter(Boolean).join(" ")}
              >
                <td className={styles.menuCell}>
                  <button
                    type="button"
                    className={styles.rowMenuButton}
                    aria-label={`Ações da linha ${index.toString(16).padStart(2, "0").toUpperCase()}`}
                    aria-haspopup="menu"
                    aria-expanded={openMenuIndex === index}
                    disabled={isInteractionDisabled}
                    onClick={(event) => openRowMenu(index, event.currentTarget)}
                  >
                    <span className={styles.ms} aria-hidden="true">menu</span>
                  </button>
                </td>
                <td>
                  {index.toString(16).padStart(2, "0").toUpperCase()}
                </td>
                <td>
                  <input
                    type="text"
                    disabled={isInteractionDisabled}
                    value={drafts[`${index}:binary`] ?? (row & MEMORY_WORD_MASK).toString(2).padStart(MEMORY_WORD_BITS, "0")}
                    onChange={(e) => handleChange(e, Column.binary, index)}
                    onBlur={() => {
                      clearDraft(Column.binary, index);
                      setCurrentField(undefined);
                    }}
                    onFocus={(event) => handleFocus(event, row)}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    disabled={isInteractionDisabled}
                    value={drafts[`${index}:hexa`] ?? (row & MEMORY_WORD_MASK).toString(16).padStart(MEMORY_WORD_BITS / 4, "0").toUpperCase()}
                    onChange={(e) => handleChange(e, Column.hexa, index)}
                    onBlur={() => {
                      clearDraft(Column.hexa, index);
                      setCurrentField(undefined);
                    }}
                    onFocus={(event) => handleFocus(event, row)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openMenuIndex !== null && createPortal(
        <div
          ref={menuRef}
          className={styles.rowMenu}
          role="menu"
          style={{ top: menuPosition.top, left: menuPosition.left }}
          onKeyDown={handleMenuKeyDown}
        >
          <button type="button" role="menuitem" data-action="reset" disabled={isInteractionDisabled} onClick={() => {
            writeWord(openMenuIndex, 0);
            closeMenu();
          }}>
            <span className={styles.ms} aria-hidden="true">restart_alt</span>
            <span>Resetar</span>
          </button>
          {openMenuIndex === frozenFromIndex ? (
            <button type="button" role="menuitem" data-action="freeze" onClick={() => {
              setFrozenFromIndex(null);
              closeMenu();
            }}>
              <span className={styles.ms} aria-hidden="true">keep_off</span>
              <span>Descongelar</span>
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              data-action="freeze"
              disabled={isInteractionDisabled || openMenuIndex < freezeCapacity.firstEnabledIndex}
              aria-disabled={isInteractionDisabled || openMenuIndex < freezeCapacity.firstEnabledIndex}
              title={openMenuIndex < freezeCapacity.firstEnabledIndex
                ? `Disponível apenas nas últimas ${freezeCapacity.maxFrozen} linhas`
                : undefined}
              onClick={() => {
                if (openMenuIndex >= freezeCapacity.firstEnabledIndex) {
                  setFrozenFromIndex(openMenuIndex);
                  closeMenu();
                }
              }}
            >
              <span className={styles.ms} aria-hidden="true">keep</span>
              <span>Congelar a partir daqui</span>
            </button>
          )}
        </div>,
        document.body
      )}
    </>
  );
}

export default MemoryTable;

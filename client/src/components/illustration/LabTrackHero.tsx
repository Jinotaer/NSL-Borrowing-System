import {
  memo,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import heroSvg from '../../assets/labtrack-hero.svg?raw';
import {
  LABTRACK_OBJECTS,
  LABTRACK_OBJECT_MAP,
  getLabTrackObject,
} from './labTrackObjects';
import './LabTrackHero.css';

type TooltipState = {
  id: string;
  x: number;
  y: number;
  below: boolean;
};

type LabTrackHeroProps = {
  className?: string;
  /** Optional starting selection, useful for a documentation or preview page. */
  initialSelectedId?: string;
};

type SvgCanvasProps = {
  html: { __html: string };
  hostRef: RefObject<HTMLDivElement>;
};

// Touch screens use the detail panel instead of a floating tooltip; the
// panel has larger text and never covers the scaled-down artwork.
function hoverTooltipsEnabled() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(hover: hover)').matches;
}

// The raw SVG is injected once. Keeping this child memoized means tooltip and
// panel state updates cannot overwrite the manual accessibility attributes we
// place on the SVG groups.
const SvgCanvas = memo(function SvgCanvas({ html, hostRef }: SvgCanvasProps) {
  return <div ref={hostRef} className="lth-canvas" dangerouslySetInnerHTML={html} />;
});

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Namespace every internal id (gradients, filters, masks, markers and titles)
 * so two copies of the illustration can live on one page without collisions.
 * The data-object and data-frame values remain untouched for interaction.
 */
function namespaceSvgIds(svg: SVGSVGElement, prefix: string) {
  const idMap = new Map<string, string>();

  svg.querySelectorAll<SVGElement>('[id]').forEach((node) => {
    const oldId = node.getAttribute('id');
    if (!oldId || oldId.startsWith(`${prefix}-`)) return;
    const nextId = `${prefix}-${oldId}`;
    idMap.set(oldId, nextId);
    node.setAttribute('id', nextId);
  });

  const rewriteUrl = (value: string) =>
    value.replace(/url\(#([^)]+)\)/g, (match, oldId: string) => {
      const nextId = idMap.get(oldId);
      return nextId ? `url(#${nextId})` : match;
    });

  const referenceAttributes = [
    'fill',
    'stroke',
    'filter',
    'mask',
    'clip-path',
    'marker-start',
    'marker-mid',
    'marker-end',
  ];

  svg.querySelectorAll<Element>('*').forEach((node) => {
    for (const attribute of referenceAttributes) {
      const value = node.getAttribute(attribute);
      if (value?.includes('url(#')) node.setAttribute(attribute, rewriteUrl(value));
    }

    for (const attribute of ['href', 'xlink:href']) {
      const value = node.getAttribute(attribute);
      if (!value?.startsWith('#')) continue;
      const nextId = idMap.get(value.slice(1));
      if (nextId) node.setAttribute(attribute, `#${nextId}`);
    }

    const labelledBy = node.getAttribute('aria-labelledby');
    if (labelledBy) {
      node.setAttribute(
        'aria-labelledby',
        labelledBy
          .split(/\s+/)
          .map((id) => idMap.get(id) ?? id)
          .join(' '),
      );
    }
  });
}

export function LabTrackHero({ className, initialSelectedId }: LabTrackHeroProps) {
  const instanceId = useId();
  const idPrefix = `lth-${instanceId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const instructionsId = `${idPrefix}-instructions`;
  const panelId = `${idPrefix}-panel`;
  const pickerId = `${idPrefix}-picker`;

  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const svgMarkup = useMemo(() => ({ __html: heroSvg }), []);

  const [hoverId, setHoverId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => getLabTrackObject(initialSelectedId)?.id ?? null,
  );
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const activeId = hoverId ?? focusId;
  const selectedObject = getLabTrackObject(selectedId);
  const tooltipObject = tooltip ? getLabTrackObject(tooltip.id) : null;

  useLayoutEffect(() => {
    const host = hostRef.current;
    const svg = host?.querySelector('svg');
    if (!host || !svg) return;

    if (host.dataset.ns !== idPrefix) {
      namespaceSvgIds(svg, idPrefix);
      host.dataset.ns = idPrefix;
    }

    host.querySelectorAll<SVGGElement>('[data-object]').forEach((group) => {
      const id = group.getAttribute('data-object');
      const object = id ? LABTRACK_OBJECT_MAP.get(id) : undefined;
      if (!object) {
        group.setAttribute('aria-hidden', 'true');
        group.removeAttribute('tabindex');
        return;
      }

      group.setAttribute('tabindex', '0');
      group.setAttribute('role', 'button');
      group.setAttribute('focusable', 'true');
      group.setAttribute('aria-label', `${object.name}. ${object.type}. Press Enter or Space to view details.`);
      group.setAttribute('aria-pressed', 'false');
      group.setAttribute('aria-controls', panelId);
      group.setAttribute('data-hover', 'false');
      group.setAttribute('data-selected', 'false');
    });

    host.querySelectorAll<SVGGElement>('[data-frame]').forEach((frame) => {
      frame.setAttribute('aria-hidden', 'true');
      frame.setAttribute('data-active', 'false');
      frame.setAttribute('data-selected', 'false');
    });
  }, [idPrefix, panelId]);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    host.querySelectorAll<SVGGElement>('[data-object]').forEach((group) => {
      const id = group.getAttribute('data-object');
      const isActive = id === activeId;
      const isSelected = id === selectedId;
      group.setAttribute('data-hover', String(isActive));
      group.setAttribute('data-selected', String(isSelected));
      group.setAttribute('aria-pressed', String(isSelected));
    });

    host.querySelectorAll<SVGGElement>('[data-frame]').forEach((frame) => {
      const id = frame.getAttribute('data-frame');
      frame.setAttribute('data-active', String(id === activeId));
      frame.setAttribute('data-selected', String(id === selectedId));
    });
  }, [activeId, selectedId]);

  const findGroup = (target: EventTarget | null): SVGGElement | null => {
    if (!(target instanceof Element)) return null;
    return target.closest('[data-object]') as SVGGElement | null;
  };

  const getGroup = (id: string) =>
    hostRef.current?.querySelector<SVGGElement>(`[data-object="${id}"]`) ?? null;

  const showTooltipForGroup = (id: string) => {
    const stage = stageRef.current;
    const group = getGroup(id);
    if (!stage || !group) return;

    const stageRect = stage.getBoundingClientRect();
    const groupRect = group.getBoundingClientRect();
    if (stageRect.width === 0 || groupRect.width === 0) return;

    const halfWidth = Math.max(8, Math.min(124, stageRect.width / 2 - 8));
    const top = groupRect.top - stageRect.top;
    const bottom = groupRect.bottom - stageRect.top;
    const below = top < 84 || bottom + 62 > stageRect.height;

    setTooltip({
      id,
      x: clamp(groupRect.left - stageRect.left + groupRect.width / 2, halfWidth, stageRect.width - halfWidth),
      y: below
        ? Math.min(bottom + 10, stageRect.height - 58)
        : Math.max(top - 10, 54),
      below,
    });
  };

  const showTooltipAtPointer = (event: ReactPointerEvent<HTMLDivElement>, id: string) => {
    if (!hoverTooltipsEnabled()) {
      setTooltip(null);
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;

    const rect = stage.getBoundingClientRect();
    if (rect.width === 0) return;

    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    const halfWidth = Math.max(8, Math.min(124, rect.width / 2 - 8));
    const below = pointerY < 78;

    setTooltip({
      id,
      x: clamp(pointerX, halfWidth, rect.width - halfWidth),
      y: below
        ? Math.min(pointerY + 16, rect.height - 58)
        : Math.max(pointerY - 14, 54),
      below,
    });
  };

  const handlePointerOver = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;

    const id = findGroup(event.target)?.getAttribute('data-object') ?? null;
    if (!id) {
      setHoverId(null);
      if (focusId) showTooltipForGroup(focusId);
      else setTooltip(null);
      return;
    }

    setHoverId(id);
    showTooltipAtPointer(event, id);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;

    const id = findGroup(event.target)?.getAttribute('data-object') ?? null;
    if (!id) {
      if (hoverId) {
        setHoverId(null);
        if (focusId) showTooltipForGroup(focusId);
        else setTooltip(null);
      }
      return;
    }
    if (id !== hoverId) setHoverId(id);
    showTooltipAtPointer(event, id);
  };

  const handlePointerLeave = () => {
    setHoverId(null);
    if (focusId) showTooltipForGroup(focusId);
    else setTooltip(null);
  };

  const handleFocus = (event: ReactFocusEvent<HTMLDivElement>) => {
    const id = findGroup(event.target)?.getAttribute('data-object') ?? null;
    if (!id) return;
    setFocusId(id);
    if (!hoverId) showTooltipForGroup(id);
  };

  const handleBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget as Node | null;
    if (nextTarget && event.currentTarget.contains(nextTarget)) return;

    setFocusId(null);
    if (!hoverId) setTooltip(null);
  };

  const clearObjectFocus = () => {
    const active = document.activeElement;
    if (active instanceof Element && active.closest('[data-object]')) {
      (active as HTMLElement).blur();
    }
  };

  const selectObject = (
    id: string,
    options: { focus?: boolean; showTooltip?: boolean } = {},
  ) => {
    const shouldFocus = options.focus ?? true;
    const shouldShowTooltip = options.showTooltip ?? true;

    setSelectedId(id);
    if (shouldFocus) {
      setFocusId(id);
      getGroup(id)?.focus({ preventScroll: true });
    } else {
      clearObjectFocus();
      setFocusId(null);
    }

    if (shouldShowTooltip) showTooltipForGroup(id);
    else setTooltip(null);
  };

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const group = findGroup(event.target);
    const id = group?.getAttribute('data-object');
    if (!id) {
      clearObjectFocus();
      setSelectedId(null);
      setHoverId(null);
      setFocusId(null);
      setTooltip(null);
      return;
    }

    // Pointer taps use the panel; mouse clicks and keyboard selections also
    // move focus and show the floating tooltip.
    const canHover = hoverTooltipsEnabled();
    selectObject(id, { focus: canHover, showTooltip: canHover });
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      setSelectedId(null);
      setTooltip(null);
      return;
    }

    const group = findGroup(event.target);
    const id = group?.getAttribute('data-object');
    if (!group || !id) return;

    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      selectObject(id);
      return;
    }

    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0;
    if (direction === 0) return;

    event.preventDefault();
    const groups = Array.from(hostRef.current?.querySelectorAll<SVGGElement>('[data-object]') ?? []);
    const currentIndex = groups.indexOf(group);
    if (currentIndex === -1) return;

    const nextGroup = groups[(currentIndex + direction + groups.length) % groups.length];
    const nextId = nextGroup.getAttribute('data-object');
    if (!nextId) return;

    nextGroup.focus({ preventScroll: true });
    setFocusId(nextId);
    showTooltipForGroup(nextId);
  };

  const resetSelection = () => {
    setSelectedId(null);
    setTooltip(null);
  };

  const handlePickerChange = (event: ReactChangeEvent<HTMLSelectElement>) => {
    clearObjectFocus();
    const id = event.target.value;
    if (!id) {
      resetSelection();
      return;
    }
    setSelectedId(id);
    setFocusId(null);
    setTooltip(null);
  };

  const selectedIndex = selectedObject
    ? LABTRACK_OBJECTS.findIndex((object) => object.id === selectedObject.id) + 1
    : 0;
  const objectCount = LABTRACK_OBJECTS.length;

  return (
    <section className={['labtrack-hero', className].filter(Boolean).join(' ')}>
      <div className="lth-shell">
        <div
          ref={stageRef}
          className="lth-stage"
          role="group"
          aria-label="Interactive laboratory workbench"
          aria-describedby={instructionsId}
          onPointerOver={handlePointerOver}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
        >
          <SvgCanvas html={svgMarkup} hostRef={hostRef} />

          <div
            className="lth-tooltip"
            role="tooltip"
            aria-hidden="true"
            data-visible={tooltipObject ? 'true' : 'false'}
            data-below={tooltip?.below ? 'true' : 'false'}
            style={{ left: tooltip?.x ?? 0, top: tooltip?.y ?? 0 }}
          >
            {tooltipObject && (
              <>
                <span className="lth-tooltip-name">{tooltipObject.name}</span>
                <span className="lth-tooltip-type">{tooltipObject.type}</span>
              </>
            )}
          </div>

          <p id={instructionsId} className="lth-sr-only">
            Use Tab or the arrow keys to move between objects. Press Enter or Space to show
            details. Press Escape to clear the selection.
          </p>
        </div>

        <div className="lth-picker">
          <label className="lth-picker-label" htmlFor={pickerId}>
            Explore object
          </label>
          <select
            id={pickerId}
            className="lth-picker-select"
            value={selectedId ?? ''}
            onChange={handlePickerChange}
          >
            <option value="">Choose an object…</option>
            {LABTRACK_OBJECTS.map((object) => (
              <option key={object.id} value={object.id}>
                {object.name}
              </option>
            ))}
          </select>
        </div>

        <div className="lth-meta">
          <span className="lth-hint lth-hint-keyboard">
            <kbd>Tab</kbd> move
            <span aria-hidden="true">·</span>
            <kbd>Enter</kbd> inspect
            <span aria-hidden="true">·</span>
            hover to identify
          </span>
          <span className="lth-hint lth-hint-touch">
            Tap an object or use the object picker.
          </span>
          <button
            type="button"
            className="lth-reset"
            onClick={resetSelection}
            disabled={!selectedObject}
            aria-label="Reset selected object"
          >
            Reset selection
          </button>
        </div>

        <div className="lth-panel" id={panelId} aria-live="polite" aria-atomic="true">
          <div className="lth-panel-inner" key={selectedObject?.id ?? 'empty'}>
            <p className="lth-eyebrow">{selectedObject ? selectedObject.type : 'Interactive bench'}</p>
            <h3 className="lth-title">{selectedObject ? selectedObject.name : 'Explore the workbench'}</h3>
            <p className="lth-description">
              {selectedObject
                ? selectedObject.description
                : 'Hover or focus an object to see its name. Select it with a click, Enter, or Space to read a short note about its role in the laboratory.'}
            </p>
            <div className="lth-foot">
              <span className="lth-note">Demonstration scene — no live inventory records.</span>
              <span className="lth-index">
                {selectedObject
                  ? `Demo object ${String(selectedIndex).padStart(2, '0')} / ${objectCount}`
                  : `${objectCount} objects`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

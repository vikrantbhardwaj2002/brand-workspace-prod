// A table box that scrolls on its own keeps the wheel for the whole swipe, even at its top or bottom.
// Once the box can go no further that way, scroll the page instead, so one swipe carries on past the table.

const LINE_HEIGHT_PX = 16;

const isScrollable = (element) =>
  /(auto|scroll)/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight;

function pageScrollerAround(box) {
  for (let element = box.parentElement; element; element = element.parentElement) {
    if (isScrollable(element)) return element;
  }
  return document.scrollingElement ?? document.documentElement;
}

function wheelDeltaInPixels(event) {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * LINE_HEIGHT_PX;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return event.deltaY * window.innerHeight;
  return event.deltaY;
}

export function passScrollToPageAtEdges(box) {
  const onWheel = (event) => {
    const isVertical = Math.abs(event.deltaY) > Math.abs(event.deltaX);
    if (!isVertical || event.ctrlKey || box.scrollHeight <= box.clientHeight) return;
    const scrollingDown = event.deltaY > 0;
    const atTop = box.scrollTop <= 0;
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 1;
    if (scrollingDown ? !atBottom : !atTop) return;
    event.preventDefault();
    pageScrollerAround(box).scrollBy({ top: wheelDeltaInPixels(event) });
  };
  box.addEventListener("wheel", onWheel, { passive: false });
  return () => box.removeEventListener("wheel", onWheel);
}

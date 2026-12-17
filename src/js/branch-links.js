/* WAF — Links built from a branch record (shared by the home map and the branches page). */

/* "Directions": the branch's own Google Maps link (mapsUrl), opened in a new tab.
   Without one, a route to its coordinates; null hides the button. */
export const directionsUrl = (branch) => {
  if (branch.mapsUrl) return branch.mapsUrl;
  if (typeof branch.lat === "number" && typeof branch.lng === "number") {
    return `https://www.google.com/maps/dir/?api=1&destination=${branch.lat},${branch.lng}`;
  }
  return null;
};

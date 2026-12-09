/* WAF — Links built from a branch record (shared by the home map and the branches page). */

/* "Directions": the branch's own Google Maps link when it has one,
   otherwise a Google Maps route to its coordinates; null hides the button.
   Temporary coordinates (coordsPlaceholder) are never offered as a route. */
export const directionsUrl = (branch) => {
  if (branch.googleMapsUrl) return branch.googleMapsUrl;
  if (branch.coordsPlaceholder) return null;
  if (typeof branch.lat === "number" && typeof branch.lng === "number") {
    return `https://www.google.com/maps/dir/?api=1&destination=${branch.lat},${branch.lng}`;
  }
  return null;
};

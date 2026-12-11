"use client";

import { useState } from "react";

export type Photo = { path: string; url?: string };

export function PhotoOrder({ initial }: { initial: Photo[] }) {
  const [photos, setPhotos] = useState(initial);
  const changed = photos.some((photo, i) => photo.path !== initial[i]?.path) || photos.length !== initial.length;

  function makeCover(index: number) {
    setPhotos(current => [current[index], ...current.filter((_, position) => position !== index)]);
  }

  return <>
    {initial.map((photo, i) => <input key={i} type="hidden" name="originalPhoto" value={photo.path} />)}
    {photos.length > 0 ? <ol className="photo-grid">
      {photos.map((photo, index) => <li key={photo.path + ":" + index}>
        <input type="hidden" name="photoPath" value={photo.path} />
        {photo.url ? <img src={photo.url} alt={index === 0 ? "Cover photo" : "Listing photo " + (index + 1)} loading="lazy" />
          : <span className="photo-unavailable">Preview unavailable</span>}
        <div className="photo-actions">
          {index === 0 ? <span className="status">Cover photo</span> : <button type="button" onClick={() => makeCover(index)}>Make cover</button>}
          <button type="button" aria-label={"Remove photo " + (index + 1)} onClick={() => setPhotos(current => current.filter((_, i) => i !== index))}>Remove</button>
        </div>
      </li>)}
    </ol> : <p className="empty">No listing photos. Upload an image to add a cover.</p>}
    {changed && <div className="inline">
      <button className="primary">Save photo changes</button>
      <button type="button" onClick={() => setPhotos(initial)}>Undo changes</button>
    </div>}
  </>;
}

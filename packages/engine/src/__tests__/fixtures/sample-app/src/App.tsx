import React from 'react';

export function App({ onOpen }: { onOpen: () => void }) {
  return (
    <div onClick={onOpen}>
      <img src="/logo.png" />
      <img src="/hero.png" alt="Product hero" />
      <button onClick={onOpen}>Open</button>
    </div>
  );
}

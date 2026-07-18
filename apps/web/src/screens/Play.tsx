import { useParams } from 'react-router';

// Placeholder — G3a owns this screen. Kept to a bare heading so G1's router
// and composition root can be verified end to end without blocking G3a's work.
export function Play(): React.JSX.Element {
  const { categoryId } = useParams();

  return (
    <main>
      <h1>Play{categoryId ? `: ${categoryId}` : ''}</h1>
    </main>
  );
}

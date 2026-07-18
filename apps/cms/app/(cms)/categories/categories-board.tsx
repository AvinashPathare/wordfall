'use client';

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { reorderCategoriesAction } from '../../../src/server/actions/category-server-actions';
import type { CategoryRow } from '../../../src/server/materialize';
import { CategoryForm } from './category-form';
import { CategoryRowItem } from './category-row';
import type { CategoryViewRow } from './types';

interface CategoriesBoardProps {
  categories: CategoryViewRow[];
  pendingDeletions: CategoryRow[];
}

/**
 * Client-side shell for the whole `/categories` screen: the "new category"
 * form toggle, the `@dnd-kit` sortable list, and the read-only pending-
 * deletions strip. `items` is local state (dnd-kit needs somewhere to put
 * the optimistic reorder immediately, before the server round-trip
 * resolves) reconciled back to the server's `categories` prop on every
 * render — `reorderCategoriesAction`/every row-level action all call
 * `revalidatePath('/categories')`, which re-renders the Server Component
 * parent (`page.tsx`) and flows fresh props down here.
 */
export function CategoriesBoard({ categories, pendingDeletions }: CategoriesBoardProps) {
  const router = useRouter();
  const [items, setItems] = useState(categories);
  const [showCreate, setShowCreate] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    setItems(categories);
  }, [categories]);

  async function handleDragEnd(event: DragEndEvent): Promise<void> {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const oldIndex = items.findIndex((item) => item.id === active.id);
    const newIndex = items.findIndex((item) => item.id === over.id);
    if (oldIndex === -1 || newIndex === -1) {
      return;
    }

    const reordered = arrayMove(items, oldIndex, newIndex);
    setItems(reordered);
    await reorderCategoriesAction(reordered.map((item) => item.id));
    router.refresh();
  }

  return (
    <div className="wf-categories-board">
      <div className="wf-categories-header">
        <h1>Categories</h1>
        <button type="button" className="wf-button" onClick={() => setShowCreate((value) => !value)}>
          {showCreate ? 'Close' : 'New category'}
        </button>
      </div>

      {showCreate ? <CategoryForm mode="create" onSaved={() => setShowCreate(false)} /> : null}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
          <ul className="wf-category-list">
            {items.map((category) => (
              <CategoryRowItem key={category.id} category={category} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {items.length === 0 ? <p className="wf-empty">No categories yet — add one above.</p> : null}

      {pendingDeletions.length > 0 ? (
        <div className="wf-pending-deletions">
          <h2>Pending deletions</h2>
          <ul className="wf-category-list wf-category-list-readonly">
            {pendingDeletions.map((category) => (
              <li key={category.id} className="wf-category-card wf-category-card-deleted" data-category-id={category.id}>
                <span className="wf-swatch" style={{ background: category.color }} aria-hidden="true" />
                <span className="wf-category-emoji" aria-hidden="true">
                  {category.emoji}
                </span>
                <span className="wf-category-name">{category.name}</span>
                <span className="wf-badge wf-badge-deleted">Deleted · Draft</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Link from 'next/link';
import { useState } from 'react';
import { deleteCategoryAction, toggleCategoryEnabledAction } from '../../../src/server/actions/category-server-actions';
import { CategoryForm } from './category-form';
import type { CategoryViewRow } from './types';

const STATUS_LABEL: Record<CategoryViewRow['status'], string> = {
  new: 'New · Draft',
  edited: 'Edited · Draft',
  unchanged: '',
};

interface CategoryRowItemProps {
  category: CategoryViewRow;
}

/** One draggable row in the categories list — `useSortable` wires it into the parent `<DndContext>`'s reorder gesture; toggling into edit mode swaps the row's display for a `CategoryForm`. */
export function CategoryRowItem({ category }: CategoryRowItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: category.id });
  const [editing, setEditing] = useState(false);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: transition ?? undefined,
    opacity: isDragging ? 0.5 : 1,
  };

  if (editing) {
    return (
      <li
        ref={setNodeRef}
        style={style}
        className="wf-category-card wf-category-card-editing"
        data-category-id={category.id}
      >
        <CategoryForm mode="edit" category={category} onSaved={() => setEditing(false)} />
        <button type="button" className="wf-button-secondary" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </li>
    );
  }

  return (
    <li ref={setNodeRef} style={style} className="wf-category-card" data-category-id={category.id}>
      <button type="button" className="wf-drag-handle" aria-label={`Reorder ${category.name}`} {...attributes} {...listeners}>
        ⠿
      </button>
      <span className="wf-swatch" style={{ background: category.color }} aria-hidden="true" />
      <span className="wf-category-emoji" aria-hidden="true">
        {category.emoji}
      </span>
      <span className="wf-category-name">{category.name}</span>

      {STATUS_LABEL[category.status] ? (
        <span className={`wf-badge wf-badge-${category.status}`}>{STATUS_LABEL[category.status]}</span>
      ) : null}
      {!category.enabled ? <span className="wf-badge wf-badge-disabled">Disabled</span> : null}

      <span className="wf-category-actions">
        <Link className="wf-button-secondary" href={`/categories/${category.id}/words`}>
          Words
        </Link>

        <form action={toggleCategoryEnabledAction}>
          <input type="hidden" name="id" value={category.id} />
          <input type="hidden" name="enabled" value={(!category.enabled).toString()} />
          <button type="submit" className="wf-button-secondary">
            {category.enabled ? 'Disable' : 'Enable'}
          </button>
        </form>

        <button type="button" className="wf-button-secondary" onClick={() => setEditing(true)}>
          Edit
        </button>

        <form action={deleteCategoryAction}>
          <input type="hidden" name="id" value={category.id} />
          <button type="submit" className="wf-button-secondary wf-button-danger">
            Delete
          </button>
        </form>
      </span>
    </li>
  );
}

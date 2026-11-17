import type { ReactNode } from "react";

import type { Block, Inline, ReleaseNotes } from "@shared/release-notes-markdown.mjs";

import styles from "./ReleaseNotesView.module.css";

export type ReleaseNotesViewProps = {
  notes: ReleaseNotes | null;
  fallbackText?: string | null;
};

function renderInline(nodes: Inline[]): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.value;
      case "code":
        return <code className={styles.code} key={index}>{node.value}</code>;
      case "bold":
        return <strong key={index}>{renderInline(node.children)}</strong>;
      case "italic":
        return <em key={index}>{renderInline(node.children)}</em>;
      case "link": {
        let safeHref = false;
        try {
          safeHref = new URL(node.href).protocol === "https:";
        } catch {
          safeHref = false;
        }
        return safeHref ? (
          <a className={styles.link} href={node.href} key={index} rel="noopener noreferrer" target="_blank" title={node.href}>
            {renderInline(node.children)}
          </a>
        ) : renderInline(node.children);
      }
    }
  });
}

function renderBlock(block: Block, index: number): ReactNode {
  if (block.type === "paragraph") {
    return <p className={styles.paragraph} key={index}>{renderInline(block.inline)}</p>;
  }

  return (
    <ul className={styles.list} key={index}>
      {block.items.map((item, itemIndex) => (
        <li className={styles.listItem} key={itemIndex}>
          {renderInline(item.inline)}
          {item.children.length > 0 ? (
            <ul className={styles.nestedList}>
              {item.children.map((child, childIndex) => (
                <li className={styles.listItem} key={childIndex}>{renderInline(child.inline)}</li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function ReleaseNotesView({ notes, fallbackText }: ReleaseNotesViewProps) {
  if (notes && notes.sections.length > 0) {
    return (
      <div className={styles.sections}>
        {notes.sections.map((section, index) => (
          <section className={styles.section} key={index}>
            {section.heading ? <h3 className={styles.heading}>{section.heading}</h3> : null}
            {section.blocks.map(renderBlock)}
          </section>
        ))}
      </div>
    );
  }

  if (fallbackText?.trim()) {
    return <pre className={styles.fallback}>{fallbackText}</pre>;
  }

  return <p className={styles.unavailable}>Release notes are not available for this update.</p>;
}

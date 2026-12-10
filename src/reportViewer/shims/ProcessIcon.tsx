import styles from '../../panel/widgets/monitoring/page/ProcessListSection.module.scss';

// Stands in for the Monitoring page's ProcessIcon inside the report viewer bundle (see
// vite.reportViewer.config.ts): the same slot and dot the page shows while no icon has resolved.
export function ProcessIcon() {
  return (
    <span className={styles.iconSlot}>
      <span className={styles.dot} />
    </span>
  );
}

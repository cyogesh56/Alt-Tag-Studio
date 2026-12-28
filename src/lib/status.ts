// The state of one image, used by every list, badge and the report.
import { ImageRef } from './images';
import { suspiciousReason } from './audit';

export type ImageStatus = 'missing' | 'draft' | 'review' | 'decorative' | 'done';

export const STATUS_LABEL: Record<ImageStatus, string> = {
  missing: 'Missing',
  draft: 'Draft ready',
  review: 'Needs review',
  decorative: 'Decorative',
  done: 'Done',
};

export const imageStatus = (img: Pick<ImageRef, 'alt' | 'originalSrc' | 'altExpr'>, hasDraft = false): ImageStatus => {
  if (img.altExpr) return 'done';
  if (img.alt === null) return hasDraft ? 'draft' : 'missing';
  if (img.alt.trim() === '') return 'decorative';
  return suspiciousReason(img.alt, img.originalSrc) ? 'review' : 'done';
};

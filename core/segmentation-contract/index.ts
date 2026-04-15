export type {
  SegmentationResult,
  SegmentationTarget,
  SegmentationValidationError,
} from './types';

export {
  validateSegmentationResult,
  validateSegmentationTarget,
  detectSubQuestionLabelPattern,
  detectSuspiciousSubQuestionTargets,
} from './validation';

export type { SubQuestionWarning } from './validation';

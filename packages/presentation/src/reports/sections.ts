/**
 * @module @recurrsive/presentation/reports/sections
 *
 * The parts of a report a surface may ask for alone (an export of the
 * health only, say). The brief belongs to the opportunities: it is about
 * which to start with.
 */

export const REPORT_SECTIONS = ['health', 'gate', 'findings', 'opportunities'] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

import {
  borrowingByMonth,
  conditionStats,
  mostBorrowed,
  overdueList,
  summary,
} from '../reports/dashboardReports';
import { chemicalMonthlySummary, monthlyItemSummary } from '../reports/monthlyItemSummary';
import { semesterItemSummary } from '../reports/semesterItemSummary';
import { borrowingHistoryExcel, monthlyItemSummaryExcel } from '../reports/workbookExport';

// All reports aggregate from stored records -- no hardcoded values.
export const ReportService = {
  summary,
  mostBorrowed,
  borrowingByMonth,
  conditionStats,
  overdueList,
  borrowingHistoryExcel,
  monthlyItemSummary,
  chemicalMonthlySummary,
  semesterItemSummary,
  monthlyItemSummaryExcel,
};

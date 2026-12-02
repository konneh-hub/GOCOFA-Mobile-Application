import { AuthApiError } from './auth-api';
import { getApiBaseUrl } from './api-url';

export type OperationalReport = {
  generatedAt: string;
  stats: { label: string; value: number; unit: string }[];
  charts: { title: string; items: { label: string; value: number }[] }[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function getOperationalReport(token: string): Promise<OperationalReport> {
  const apiUrl = getApiBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/analytics/report`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error(`Cannot reach the Gocofa API at ${apiUrl}. Check that the server is running.`);
  }

  const payload: unknown = await response.json();
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === 'string'
      ? payload.error
      : 'The operational report could not be loaded.';
    throw new AuthApiError(message, response.status);
  }
  if (
    !isRecord(payload) ||
    typeof payload.generatedAt !== 'string' ||
    !Array.isArray(payload.stats) ||
    !Array.isArray(payload.charts)
  ) {
    throw new Error('The server returned an invalid operational report.');
  }

  const stats = payload.stats.map((stat): OperationalReport['stats'][number] => {
    if (
      !isRecord(stat) ||
      typeof stat.label !== 'string' ||
      typeof stat.value !== 'number' ||
      !Number.isFinite(stat.value) ||
      typeof stat.unit !== 'string'
    ) {
      throw new Error('The server returned invalid report statistics.');
    }
    return { label: stat.label, value: stat.value, unit: stat.unit };
  });
  const charts = payload.charts.map((chart): OperationalReport['charts'][number] => {
    if (!isRecord(chart) || typeof chart.title !== 'string' || !Array.isArray(chart.items)) {
      throw new Error('The server returned invalid report chart data.');
    }
    const items = chart.items.map((item): OperationalReport['charts'][number]['items'][number] => {
      if (
        !isRecord(item) ||
        typeof item.label !== 'string' ||
        typeof item.value !== 'number' ||
        !Number.isFinite(item.value)
      ) {
        throw new Error('The server returned invalid report chart data.');
      }
      return { label: item.label, value: item.value };
    });
    return { title: chart.title, items };
  });

  return { generatedAt: payload.generatedAt, stats, charts };
}

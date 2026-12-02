import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialDesignIcons } from '@react-native-vector-icons/material-design-icons';

import { getOperationalReport } from '@/lib/report-analytics-api';
import type { OperationalReport } from '@/lib/report-analytics-api';

const colors = {
  blue: '#123C91',
  dark: '#17243A',
  muted: '#68758A',
  border: '#D9E1ED',
  white: '#FFFFFF',
  red: '#B42318',
};

export function ReportAnalyticsPanel({ token }: { token: string }) {
  const [report, setReport] = useState<OperationalReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadReport = useCallback(async () => {
    try {
      setReport(await getOperationalReport(token));
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load the report.');
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(loadReport);
  }, [loadReport]);

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.blue} />
        <Text style={styles.mutedText}>Building operational report…</Text>
      </View>
    );
  }

  if (error || !report) {
    return (
      <View style={styles.errorPanel}>
        <Text style={styles.errorText}>{error ?? 'The report is unavailable.'}</Text>
        <Pressable onPress={() => {
          setIsLoading(true);
          setError(null);
          void loadReport();
        }}>
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.heading}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Operational report</Text>
          <Text style={styles.subtitle}>
            Generated {new Date(report.generatedAt).toLocaleString()}
          </Text>
        </View>
        <MaterialDesignIcons color={colors.blue} name="chart-box" size={24} />
      </View>

      <View style={styles.statsGrid}>
        {report.stats.map((stat) => (
          <View key={stat.label} style={styles.statCard}>
            <Text style={styles.statValue}>
              {stat.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
              {stat.unit ? ` ${stat.unit}` : ''}
            </Text>
            <Text numberOfLines={2} style={styles.statLabel}>{stat.label}</Text>
          </View>
        ))}
      </View>

      {report.charts.map((chart) => {
        const maximum = Math.max(1, ...chart.items.map((item) => item.value));
        return (
          <View key={chart.title} style={styles.chartCard}>
            <Text style={styles.chartTitle}>{chart.title}</Text>
            {chart.items.map((item) => (
              <View key={item.label} style={styles.chartRow}>
                <View style={styles.chartLabels}>
                  <Text style={styles.chartLabel}>{formatLabel(item.label)}</Text>
                  <Text style={styles.chartValue}>
                    {item.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </Text>
                </View>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.bar,
                      { width: `${Math.min(100, (item.value / maximum) * 100)}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

function formatLabel(label: string) {
  if (!/^\d{4}-\d{2}$/.test(label)) return label;
  const [year, month] = label.split('-').map(Number);
  return new Intl.DateTimeFormat('en', { month: 'short' }).format(
    new Date(year, month - 1, 1),
  );
}

const styles = StyleSheet.create({
  container: { gap: 12, marginBottom: 16 },
  loading: {
    minHeight: 120,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  mutedText: { color: colors.muted, fontSize: 13 },
  errorPanel: { gap: 7, padding: 13, borderRadius: 12, backgroundColor: '#FDEDEC' },
  errorText: { color: colors.red, fontSize: 13, lineHeight: 19 },
  retryText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.dark, fontSize: 17, fontWeight: '800' },
  subtitle: { marginTop: 3, color: colors.muted, fontSize: 12 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  statCard: {
    width: '48%',
    minHeight: 77,
    flexGrow: 1,
    justifyContent: 'center',
    gap: 4,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 13,
    backgroundColor: colors.white,
  },
  statValue: { color: colors.blue, fontSize: 19, fontWeight: '800' },
  statLabel: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  chartCard: {
    gap: 9,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 13,
    backgroundColor: colors.white,
  },
  chartTitle: { color: colors.dark, fontSize: 13, fontWeight: '800' },
  chartRow: { gap: 5 },
  chartLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  chartLabel: { color: colors.dark, fontSize: 12 },
  chartValue: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  track: { height: 7, overflow: 'hidden', borderRadius: 4, backgroundColor: '#EDF1F7' },
  bar: { height: 7, borderRadius: 4, backgroundColor: colors.blue },
});

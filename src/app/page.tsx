'use client';

import { useState, useCallback } from 'react';
import { Upload, FileJson, AlertCircle, CheckCircle, Loader2, ChevronRight, Copy, Download } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';

interface GrafanaPanel {
  id: number;
  title: string;
  type: string;
  targets: Array<{
    expr: string;
    refId: string;
  }>;
  gridPos?: { x: number; y: number; w: number; h: number };
}

interface GrafanaDashboard {
  title: string;
  panels: GrafanaPanel[];
  templating?: { list: unknown[] };
}

interface ConversionResult {
  panelId: number;
  panelTitle: string;
  originalQuery: string;
  esQuery: string;
  status: 'success' | 'error';
  error?: string;
}

export default function DashboardMigration() {
  const [grafanaJson, setGrafanaJson] = useState<string>('');
  const [esConfig, setEsConfig] = useState({
    url: 'http://localhost:9200',
    indexPattern: 'metrics-*',
    timeField: '@timestamp',
  });
  const [conversionResults, setConversionResults] = useState<ConversionResult[]>([]);
  const [isConverting, setIsConverting] = useState(false);
  const [parsedDashboard, setParsedDashboard] = useState<GrafanaDashboard | null>(null);
  const [parsedError, setParsedError] = useState<string>('');

  const parseDashboard = useCallback(() => {
    try {
      const parsed = JSON.parse(grafanaJson) as GrafanaDashboard;
      if (!parsed.title) {
        throw new Error('Invalid dashboard: missing title');
      }
      if (!parsed.panels || !Array.isArray(parsed.panels)) {
        throw new Error('Invalid dashboard: missing panels array');
      }
      setParsedDashboard(parsed);
      setParsedError('');
    } catch (e) {
      setParsedError(e instanceof Error ? e.message : 'Failed to parse JSON');
      setParsedDashboard(null);
    }
  }, [grafanaJson]);

  const handleFileUpload = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result as string;
        setGrafanaJson(content);
      };
      reader.readAsText(file);
    }
  }, []);

  const convertToKibana = useCallback(async () => {
    if (!parsedDashboard) return;
    
    setIsConverting(true);
    setConversionResults([]);
    
    const results: ConversionResult[] = [];
    
    try {
      for (const panel of parsedDashboard.panels) {
        if (panel.targets && panel.targets.length > 0) {
          for (const target of panel.targets) {
            if (target.expr) {
              try {
                const response = await fetch('/api/convert', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    promql: target.expr,
                    esConfig,
                    panelTitle: panel.title,
                  }),
                });
                
                const data = await response.json();
                
                results.push({
                  panelId: panel.id,
                  panelTitle: panel.title,
                  originalQuery: target.expr,
                  esQuery: data.result || data.error || '',
                  status: data.result ? 'success' : 'error',
                  error: data.error,
                });
              } catch (err) {
                results.push({
                  panelId: panel.id,
                  panelTitle: panel.title,
                  originalQuery: target.expr,
                  esQuery: '',
                  status: 'error',
                  error: err instanceof Error ? err.message : 'Conversion failed',
                });
              }
            }
          }
        }
      }
    } finally {
      setConversionResults(results);
      setIsConverting(false);
    }
  }, [parsedDashboard, esConfig]);

  const exportKibanaDashboard = useCallback(() => {
    const kibanaDashboard = {
      objects: conversionResults
        .filter((r) => r.status === 'success')
        .map((result, index) => ({
          id: `visualization-${result.panelId}-${index}`,
          type: 'visualization',
          attributes: {
            title: result.panelTitle,
            description: `Converted from Grafana panel: ${result.panelTitle}\nPromQL: ${result.originalQuery}`,
            visState: JSON.stringify({
              title: result.panelTitle,
              type: 'line',
              aggs: [],
              params: {
                type: 'line',
              },
            }),
            uiStateJSON: '{}',
          },
          references: [
            {
              name: 'kibanaSavedObjectMeta.searchSourceJSON.index',
              type: 'index-pattern',
              id: 'metrics-*',
            },
          ],
        })),
    };
    
    const blob = new Blob([JSON.stringify(kibanaDashboard, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${parsedDashboard?.title || 'dashboard'}-kibana-export.ndjson`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [conversionResults, parsedDashboard]);

  const copyToClipboard = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800">
      <div className="container mx-auto max-w-7xl px-4 py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-4xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            Grafana to Kibana Dashboard Migrator
          </h1>
          <p className="mt-2 text-lg text-muted-foreground">
            Convert your Prometheus-based Grafana dashboards to Elasticsearch-compatible Kibana visualizations
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Left Column - Input */}
          <div className="space-y-6">
            {/* Grafana Dashboard Input */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileJson className="h-5 w-5" />
                  Grafana Dashboard JSON
                </CardTitle>
                <CardDescription>
                  Paste your Grafana dashboard JSON or upload a file
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-4">
                  <Button variant="outline" className="w-full" asChild>
                    <label className="cursor-pointer">
                      <Upload className="mr-2 h-4 w-4" />
                      Upload JSON File
                      <input
                        type="file"
                        accept=".json"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                  </Button>
                  <Button onClick={parseDashboard} disabled={!grafanaJson}>
                    Parse Dashboard
                  </Button>
                </div>
                
                <Textarea
                  placeholder='Paste your Grafana dashboard JSON here...'
                  value={grafanaJson}
                  onChange={(e) => setGrafanaJson(e.target.value)}
                  className="min-h-[300px] font-mono text-sm"
                />
                
                {parsedError && (
                  <div className="flex items-center gap-2 text-red-500">
                    <AlertCircle className="h-4 w-4" />
                    <span className="text-sm">{parsedError}</span>
                  </div>
                )}
                
                {parsedDashboard && (
                  <div className="flex items-center gap-2 text-green-500">
                    <CheckCircle className="h-4 w-4" />
                    <span className="text-sm">
                      Dashboard loaded: &quot;{parsedDashboard.title}&quot; with {parsedDashboard.panels.length} panels
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Elasticsearch Configuration */}
            <Card>
              <CardHeader>
                <CardTitle>Elasticsearch Configuration</CardTitle>
                <CardDescription>
                  Configure your target Elasticsearch index
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="es-url">Elasticsearch URL</Label>
                  <Input
                    id="es-url"
                    placeholder="http://localhost:9200"
                    value={esConfig.url}
                    onChange={(e) => setEsConfig({ ...esConfig, url: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="index-pattern">Index Pattern</Label>
                  <Input
                    id="index-pattern"
                    placeholder="metrics-*"
                    value={esConfig.indexPattern}
                    onChange={(e) => setEsConfig({ ...esConfig, indexPattern: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="time-field">Time Field</Label>
                  <Input
                    id="time-field"
                    placeholder="@timestamp"
                    value={esConfig.timeField}
                    onChange={(e) => setEsConfig({ ...esConfig, timeField: e.target.value })}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Convert Button */}
            <Button
              onClick={convertToKibana}
              disabled={!parsedDashboard || isConverting}
              className="w-full"
              size="lg"
            >
              {isConverting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Converting Queries...
                </>
              ) : (
                <>
                  <ChevronRight className="mr-2 h-4 w-4" />
                  Convert to Kibana
                </>
              )}
            </Button>
          </div>

          {/* Right Column - Results */}
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Conversion Results</CardTitle>
                <CardDescription>
                  {conversionResults.length > 0
                    ? `${conversionResults.filter((r) => r.status === 'success').length} of ${conversionResults.length} queries converted successfully`
                    : 'Upload a dashboard and click convert to see results'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {conversionResults.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                    <FileJson className="h-12 w-12 mb-4 opacity-50" />
                    <p>No conversion results yet</p>
                  </div>
                ) : (
                  <ScrollArea className="h-[500px] pr-4">
                    <div className="space-y-4">
                      {conversionResults.map((result, index) => (
                        <div key={index} className="rounded-lg border p-4">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <Badge variant={result.status === 'success' ? 'default' : 'destructive'}>
                                {result.status === 'success' ? (
                                  <CheckCircle className="h-3 w-3 mr-1" />
                                ) : (
                                  <AlertCircle className="h-3 w-3 mr-1" />
                                )}
                                {result.status === 'success' ? 'Converted' : 'Failed'}
                              </Badge>
                              <span className="font-medium">{result.panelTitle}</span>
                            </div>
                            <div className="flex gap-1">
                              {result.esQuery && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => copyToClipboard(result.esQuery)}
                                >
                                  <Copy className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </div>
                          
                          <div className="space-y-2">
                            <div>
                              <p className="text-xs text-muted-foreground mb-1">Original PromQL:</p>
                              <code className="block rounded bg-muted p-2 text-xs overflow-x-auto">
                                {result.originalQuery}
                              </code>
                            </div>
                            
                            {result.status === 'success' && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Elasticsearch Query:</p>
                                <pre className="block rounded bg-slate-100 dark:bg-slate-800 p-2 text-xs overflow-x-auto whitespace-pre-wrap">
                                  {result.esQuery}
                                </pre>
                              </div>
                            )}
                            
                            {result.status === 'error' && result.error && (
                              <div className="text-red-500 text-xs">
                                Error: {result.error}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>

            {/* Export */}
            {conversionResults.some((r) => r.status === 'success') && (
              <Card>
                <CardHeader>
                  <CardTitle>Export</CardTitle>
                </CardHeader>
                <CardContent>
                  <Button onClick={exportKibanaDashboard} className="w-full" size="lg">
                    <Download className="mr-2 h-4 w-4" />
                    Download Kibana NDJSON Export
                  </Button>
                  <p className="text-xs text-muted-foreground mt-2 text-center">
                    Import this file into Kibana using the Saved Objects feature
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

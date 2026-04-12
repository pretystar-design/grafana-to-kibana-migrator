import { NextRequest, NextResponse } from 'next/server';
import { LLMClient, Config, HeaderUtils, Message } from 'coze-coding-dev-sdk';

const SYSTEM_PROMPT = `You are an expert at converting Prometheus PromQL queries to Elasticsearch Query DSL.

Given a PromQL query and Elasticsearch configuration, convert it to a valid Elasticsearch query.

## Rules:
1. Convert metric names to Elasticsearch field names (e.g., 'node_cpu_usage' -> 'node.cpu.usage')
2. Convert PromQL operators to Elasticsearch queries:
   - 'rate()' -> use 'date_histogram' with aggregations
   - 'increase()' -> use 'date_histogram' with 'max - min' or 'positive_only' derivative
   - 'sum()' -> use 'sum' aggregation
   - 'avg()' -> use 'avg' aggregation
   - 'max()' -> use 'max' aggregation
   - 'min()' -> use 'min' aggregation
   - 'by (label)' -> use 'terms' aggregation grouped by that label
3. Convert label matchers:
   - '{job="prometheus"}' -> 'term: { job: "prometheus" }'
   - '{job!="prometheus"}' -> 'bool: { must_not: [ { term: { job: "prometheus" } } ] }'
   - '{job=~"prom.*"}' -> 'regexp: { job: "prom.*" }'
4. Convert time functions:
   - '[5m]' time range -> 'range' query with 'gte/sgte' for ES 8.x or 'query' with time filter for Kibana Lens
5. Preserve the semantic meaning of the query

## Output Format:
Return a JSON object with the Elasticsearch/Lens query structure that can be used in Kibana.

Example conversion:
- Input: rate(node_cpu_usage{job="prometheus"}[5m])
- Output:
{
  "query": {
    "bool": {
      "filter": [
        { "term": { "job": "prometheus" } },
        { "range": { "@timestamp": { "gte": "now-5m" } } }
      ]
    }
  },
  "aggs": {
    "timeseries": {
      "date_histogram": { "field": "@timestamp", "fixed_interval": "1m" },
      "aggs": {
        "value": { "avg": { "field": "node.cpu.usage" } }
      }
    }
  }
}

IMPORTANT: Only return the JSON query object, nothing else. No explanations, no markdown formatting.`;

export async function POST(request: NextRequest) {
  try {
    const { promql, esConfig, panelTitle } = await request.json();

    if (!promql) {
      return NextResponse.json({ error: 'PromQL query is required' }, { status: 400 });
    }

    const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
    const config = new Config();
    const client = new LLMClient(config, customHeaders);

    const messages: Message[] = [
      { 
        role: 'system', 
        content: SYSTEM_PROMPT 
      },
      { 
        role: 'user', 
        content: `Convert this PromQL query for use with Kibana/Elasticsearch:

Configuration:
- Elasticsearch URL: ${esConfig.url || 'http://localhost:9200'}
- Index Pattern: ${esConfig.indexPattern || 'metrics-*'}
- Time Field: ${esConfig.timeField || '@timestamp'}
- Panel Title: ${panelTitle || 'Unknown'}

PromQL Query:
${promql}

Return only the JSON query object.` 
      },
    ];

    // Use invoke for complete response
    const response = await client.invoke(messages, {
      model: 'doubao-seed-1-8-251228',
      temperature: 0.3,
    });

    // Try to parse the response as JSON
    let result = response.content.trim();
    
    // Remove markdown code blocks if present
    if (result.startsWith('```json')) {
      result = result.slice(7);
    }
    if (result.startsWith('```')) {
      result = result.slice(3);
    }
    if (result.endsWith('```')) {
      result = result.slice(0, -3);
    }
    result = result.trim();

    try {
      JSON.parse(result);
      return NextResponse.json({ result });
    } catch {
      // If not valid JSON, return as text
      return NextResponse.json({ result });
    }
  } catch (error) {
    console.error('Conversion error:', error);
    return NextResponse.json(
      { error: 'Failed to convert query', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

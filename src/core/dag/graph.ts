// Pure graph algorithms for Pizarra Viva's reactive DAG.
// Zero dependencies on React, DOM, or external libraries.

import type { BoardEdge, BoardNode } from '../../domain/types';

export interface TopologicalSortResult {
  readonly order: string[];
  readonly hasCycle: boolean;
  readonly cycleNodeIds: string[];
}

/**
 * Computes a deterministic topological ordering using Kahn's algorithm.
 * Ties among zero in-degree nodes are broken by their original order in `nodes`.
 * Nodes involved in or blocked by a cycle are returned in `cycleNodeIds`.
 */
export function topologicalSort(
  nodes: readonly BoardNode[],
  edges: readonly BoardEdge[],
): TopologicalSortResult {
  const nodeIndex = new Map<string, number>();
  const adjacency = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();

  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].id;
    nodeIndex.set(id, i);
    adjacency.set(id, new Set<string>());
    inDegree.set(id, 0);
  }

  for (const edge of edges) {
    if (!nodeIndex.has(edge.source) || !nodeIndex.has(edge.target)) {
      continue;
    }
    const targets = adjacency.get(edge.source);
    if (targets && !targets.has(edge.target)) {
      targets.add(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  // Deterministic priority queue ordered by original node index.
  const ready: string[] = [];
  for (const node of nodes) {
    if ((inDegree.get(node.id) ?? 0) === 0) {
      ready.push(node.id);
    }
  }

  const order: string[] = [];
  while (ready.length > 0) {
    const current = ready.shift();
    if (current === undefined) {
      break;
    }
    order.push(current);

    const neighbors = adjacency.get(current);
    if (!neighbors) {
      continue;
    }

    let inserted = false;
    for (const next of neighbors) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        ready.push(next);
        inserted = true;
      }
    }

    if (inserted && ready.length > 1) {
      ready.sort((a, b) => (nodeIndex.get(a) ?? 0) - (nodeIndex.get(b) ?? 0));
    }
  }

  if (order.length === nodes.length) {
    return { order, hasCycle: false, cycleNodeIds: [] };
  }

  const visited = new Set<string>(order);
  const cycleNodeIds: string[] = [];
  for (const node of nodes) {
    if (!visited.has(node.id)) {
      cycleNodeIds.push(node.id);
    }
  }

  return {
    order,
    hasCycle: true,
    cycleNodeIds,
  };
}

/**
 * Returns true if adding a directed edge `from -> to` would introduce a cycle.
 * Immediately rejects self-loops (`from === to`).
 */
export function wouldCreateCycle(
  nodes: readonly BoardNode[],
  edges: readonly BoardEdge[],
  from: string,
  to: string,
): boolean {
  if (from === to) {
    return true;
  }

  const validNodes = new Set<string>();
  for (const node of nodes) {
    validNodes.add(node.id);
  }

  if (validNodes.size > 0 && (!validNodes.has(from) || !validNodes.has(to))) {
    return false;
  }

  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (validNodes.size > 0 && (!validNodes.has(edge.source) || !validNodes.has(edge.target))) {
      continue;
    }
    let list = adjacency.get(edge.source);
    if (!list) {
      list = [];
      adjacency.set(edge.source, list);
    }
    list.push(edge.target);
  }

  // BFS starting at `to`: if `from` is reachable from `to`, adding `from -> to` closes a cycle.
  const visited = new Set<string>([to]);
  const queue: string[] = [to];

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      break;
    }
    const neighbors = adjacency.get(current);
    if (!neighbors) {
      continue;
    }
    for (const next of neighbors) {
      if (next === from) {
        return true;
      }
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return false;
}

/**
 * Returns direct upstream (incoming) node IDs for `nodeId`, deduplicated in edge order.
 */
export function getUpstreamNodeIds(edges: readonly BoardEdge[], nodeId: string): string[] {
  const seen = new Set<string>();
  const upstream: string[] = [];
  for (const edge of edges) {
    if (edge.target === nodeId && !seen.has(edge.source)) {
      seen.add(edge.source);
      upstream.push(edge.source);
    }
  }
  return upstream;
}

/**
 * Returns direct downstream (outgoing) node IDs for `nodeId`, deduplicated in edge order.
 */
export function getDownstreamNodeIds(edges: readonly BoardEdge[], nodeId: string): string[] {
  const seen = new Set<string>();
  const downstream: string[] = [];
  for (const edge of edges) {
    if (edge.source === nodeId && !seen.has(edge.target)) {
      seen.add(edge.target);
      downstream.push(edge.target);
    }
  }
  return downstream;
}

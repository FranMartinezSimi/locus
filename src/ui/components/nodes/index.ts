import React from 'react';
import type { BoardNode } from '../../../domain/types';
import { DatasetNode } from './DatasetNode';
import { TransformNode } from './TransformNode';
import { MathNode } from './MathNode';
import { PlotNode } from './PlotNode';
import { NoteNode } from './NoteNode';
import { ShapeNode } from './ShapeNode';

export type NodeId = string;

export interface NodeRendererProps {
  node: BoardNode;
  selected: boolean;
  onStartConnect: (fromNodeId: NodeId, e: React.PointerEvent, portSide?: 'in' | 'out') => void;
  onEndConnect: (toNodeId: NodeId, portSide?: 'in' | 'out') => void;
}

export function NodeRenderer(props: NodeRendererProps): React.JSX.Element {
  const { node, selected, onStartConnect, onEndConnect } = props;
  switch (node.type) {
    case 'dataset':
      return React.createElement(DatasetNode, {
        node,
        selected,
        onStartConnect,
        onEndConnect,
      });
    case 'transform':
      return React.createElement(TransformNode, {
        node,
        selected,
        onStartConnect,
        onEndConnect,
      });
    case 'math':
      return React.createElement(MathNode, {
        node,
        selected,
        onStartConnect,
        onEndConnect,
      });
    case 'plot':
      return React.createElement(PlotNode, {
        node,
        selected,
        onStartConnect,
        onEndConnect,
      });
    case 'note':
      return React.createElement(NoteNode, {
        node,
        selected,
        onStartConnect,
        onEndConnect,
      });
    case 'shape':
      return React.createElement(ShapeNode, {
        node,
        selected,
        onStartConnect,
        onEndConnect,
      });
  }
}

export { NodeShell } from './NodeShell';
export { DatasetNode } from './DatasetNode';
export { TransformNode } from './TransformNode';
export { MathNode } from './MathNode';
export { PlotNode } from './PlotNode';
export { NoteNode } from './NoteNode';
export { ShapeNode } from './ShapeNode';

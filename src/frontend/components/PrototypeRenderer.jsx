import React from 'react';
import {
  Box,
  Button,
  CheckboxGroup,
  DynamicTable,
  Heading,
  Image,
  Inline,
  Lozenge,
  RadioGroup,
  SectionMessage,
  Select,
  Stack,
  Tag,
  Text,
  TextArea,
  TextField
} from '@forge/react';
import { toDisplayText } from './prototypeRendererUtils.js';

// chart components — imported conditionally so a missing export doesn't crash
// In UI Kit these may live under different names; we guard with a try/catch
let BarChart, LineChart, PieChart, DonutChart;
try {
  ({ BarChart, LineChart, PieChart, DonutChart } = await import('@forge/react'));
} catch (_) {
  // charts not available in this environment; skip silently
}

const HEADING_SIZE_MAP = { 1: 'xlarge', 2: 'large', 3: 'medium', 4: 'small' };

/**
 * Recursively renders a validated Prototype_Schema node to Forge UI Kit components.
 * Unknown types are skipped silently. Image nodes with non-https URLs are skipped.
 * No raw HTML, no Frame component.
 *
 * @param {{ type: string, props?: object, children?: Array }} node
 * @param {string|number} key — React key for list rendering
 * @returns {React.ReactElement|null}
 */
function renderNode(node, key) {
  if (!node || typeof node !== 'object') return null;

  const { type, props = {}, children = [] } = node;
  const renderedChildren = children.map((child, i) => renderNode(child, i));

  switch (type) {
    case 'text':
      return <Text key={key}>{props.text !== undefined ? toDisplayText(props.text) : renderedChildren}</Text>;

    case 'heading': {
      const level = props.level || 2;
      const size = HEADING_SIZE_MAP[level] || 'medium';
      return <Heading key={key} size={size}>{props.text !== undefined ? toDisplayText(props.text) : renderedChildren}</Heading>;
    }

    case 'stack':
      return <Stack key={key} {...filterLayoutProps(props)}>{renderedChildren}</Stack>;

    case 'box':
      return <Box key={key} {...filterLayoutProps(props)}>{renderedChildren}</Box>;

    case 'inline':
      return <Inline key={key} {...filterLayoutProps(props)}>{renderedChildren}</Inline>;

    case 'button':
      return <Button key={key} appearance={props.appearance}>{toDisplayText(props.label ?? props.text)}</Button>;

    case 'select':
      return (
        <Select
          key={key}
          label={toDisplayText(props.label)}
          options={normalizeOptions(props.options)}
        />
      );

    case 'radioGroup':
      return (
        <RadioGroup
          key={key}
          label={toDisplayText(props.label)}
          options={normalizeOptions(props.options)}
        />
      );

    case 'checkboxGroup':
      return (
        <CheckboxGroup
          key={key}
          label={toDisplayText(props.label)}
          options={normalizeOptions(props.options)}
        />
      );

    case 'textField':
      return <TextField key={key} label={toDisplayText(props.label)} />;

    case 'textArea':
      return <TextArea key={key} label={toDisplayText(props.label)} />;

    case 'image': {
      const url = props.url || '';
      // Security gate: skip non-https images silently
      if (!url.startsWith('https://')) return null;
      return <Image key={key} src={url} alt={toDisplayText(props.alt)} />;
    }

    case 'lozenge':
      return (
        <Lozenge key={key} appearance={props.appearance}>
          {toDisplayText(props.text)}
        </Lozenge>
      );

    case 'tag':
      return <Tag key={key} text={toDisplayText(props.text)} />;

    case 'sectionMessage':
      return (
        <SectionMessage key={key} appearance={props.appearance || 'info'}>
          <Text>{toDisplayText(props.title ?? props.text)}</Text>
        </SectionMessage>
      );

    case 'table': {
      const head = props.head || { cells: [] };
      const normalizeCell = (cell) => ({
        content: toDisplayText(cell?.content ?? cell)
      });
      const rows = (props.rows || []).map((row, i) => ({
        key: String(i),
        cells: Array.isArray(row) ? row.map(normalizeCell) : (row.cells || []).map(normalizeCell)
      }));
        return <DynamicTable key={key} head={{
          ...head,
          cells: (head.cells || []).map(normalizeCell)
        }} rows={rows} />;
    }

    case 'chart': {
      const variant = props.variant || 'bar';
      const chartProps = {
        data: props.data || [],
        xAccessor: props.xAccessor || 'x',
        yAccessor: props.yAccessor || 'y'
      };
      if (variant === 'line' && LineChart)  return <LineChart  key={key} {...chartProps} />;
      if (variant === 'pie' && PieChart)    return <PieChart   key={key} {...chartProps} />;
      if (variant === 'donut' && DonutChart) return <DonutChart key={key} {...chartProps} />;
      // Default to bar
      if (BarChart) return <BarChart key={key} {...chartProps} />;
      return null;
    }

    default:
      // Unknown type — skip silently
      return null;
  }
}

function normalizeOptions(options = []) {
  return options.map((option) => {
    if (typeof option === 'string') {
      const text = toDisplayText(option);
      return { label: text, value: text };
    }
    return {
      ...option,
      label: toDisplayText(option?.label),
      value: toDisplayText(option?.value)
    };
  });
}

/** Strip any props that aren't valid layout props to avoid prop-spread warnings. */
function filterLayoutProps(props) {
  const { gap, padding, alignItems, justifyContent, wrap, grow } = props || {};
  return Object.fromEntries(
    Object.entries({ gap, padding, alignItems, justifyContent, wrap, grow }).filter(
      ([, v]) => v !== undefined
    )
  );
}

/**
 * Renders a validated Prototype_Schema tree.
 *
 * @param {{ schema: object }} props
 */
export const PrototypeRenderer = ({ schema }) => {
  if (!schema) return <Text>No prototype available.</Text>;
  const rendered = renderNode(schema, 'root');
  return rendered || <Text>Prototype could not be rendered.</Text>;
};

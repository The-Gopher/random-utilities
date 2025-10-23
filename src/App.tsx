import React, { useState, ChangeEvent } from 'react';
import { SVG } from '@svgdotjs/svg.js';
import './App.css';

interface Transform {
  index: number;
  element: string;
  id: string;
  class: string;
  originalTransform: string;
  computedMatrix: number[];
  matrixString: string;
}

type Matrix = [number, number, number, number, number, number];

function App() {
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [transforms, setTransforms] = useState<Transform[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [transformedSvg, setTransformedSvg] = useState<string | null>(null);

  const parseTransform = (transformString: string): Matrix => {
    // Parse transform string and apply to identity matrix
    const matrix: Matrix = [1, 0, 0, 1, 0, 0]; // [a, b, c, d, e, f]
    
    if (!transformString) return matrix;

    // Regular expressions for different transform types
    const transformRegex = /(\w+)\s*\(([^)]+)\)/g;
    let match: RegExpExecArray | null;

    while ((match = transformRegex.exec(transformString)) !== null) {
      const type = match[1];
      const values = match[2].split(/[\s,]+/).map(v => parseFloat(v));

      let newMatrix: Matrix = [1, 0, 0, 1, 0, 0];

      switch (type) {
        case 'matrix':
          newMatrix = values.length === 6 ? values as Matrix : newMatrix;
          break;
        case 'translate':
          const tx = values[0] || 0;
          const ty = values[1] || 0;
          newMatrix = [1, 0, 0, 1, tx, ty];
          break;
        case 'scale':
          const sx = values[0] || 1;
          const sy = values[1] !== undefined ? values[1] : sx;
          newMatrix = [sx, 0, 0, sy, 0, 0];
          break;
        case 'rotate':
          const angle = values[0] || 0;
          const rad = (angle * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          if (values.length === 3) {
            // rotate with center point
            const cx = values[1];
            const cy = values[2];
            // translate(-cx, -cy) * rotate(angle) * translate(cx, cy)
            newMatrix = [
              cos, sin, -sin, cos,
              -cx * cos + cy * sin + cx,
              -cx * sin - cy * cos + cy
            ];
          } else {
            newMatrix = [cos, sin, -sin, cos, 0, 0];
          }
          break;
        case 'skewX':
          const skewXAngle = values[0] || 0;
          const tanX = Math.tan((skewXAngle * Math.PI) / 180);
          newMatrix = [1, 0, tanX, 1, 0, 0];
          break;
        case 'skewY':
          const skewYAngle = values[0] || 0;
          const tanY = Math.tan((skewYAngle * Math.PI) / 180);
          newMatrix = [1, tanY, 0, 1, 0, 0];
          break;
        default:
          break;
      }

      // Multiply matrices: matrix = newMatrix * matrix
      const [a, b, c, d, e, f] = matrix;
      const [na, nb, nc, nd, ne, nf] = newMatrix;
      
      matrix[0] = na * a + nb * c;
      matrix[1] = na * b + nb * d;
      matrix[2] = nc * a + nd * c;
      matrix[3] = nc * b + nd * d;
      matrix[4] = ne * a + nf * c + e;
      matrix[5] = ne * b + nf * d + f;
    }

    return matrix;
  };

  const extractTransforms = (svgString: string): Transform[] => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');
    
    // Check for parsing errors
    const parserError = doc.querySelector('parsererror');
    if (parserError) {
      throw new Error('Invalid SVG file');
    }

    const transformElements: Transform[] = [];
    const elements = doc.querySelectorAll('[transform]');

    elements.forEach((element, index) => {
      const transformAttr = element.getAttribute('transform');
      if (!transformAttr) return;
      
      const matrix = parseTransform(transformAttr);
      
      transformElements.push({
        index: index + 1,
        element: element.tagName,
        id: element.id || '',
        class: (element as SVGElement).className.baseVal || '',
        originalTransform: transformAttr,
        computedMatrix: matrix,
        matrixString: `matrix(${matrix.map(v => v.toFixed(6)).join(', ')})`
      });
    });

    return transformElements;
  };

  const applyTransformsToSvg = (svgString: string): string => {
    // Create a temporary container
    const tempDiv = document.createElement('div');
    tempDiv.style.position = 'absolute';
    tempDiv.style.left = '-9999px';
    document.body.appendChild(tempDiv);

    try {
      // Parse and add SVG to container
      tempDiv.innerHTML = svgString;
      const svgNode = tempDiv.querySelector('svg');
      if (!svgNode) {
        throw new Error('No SVG element found');
      }

      // Adopt the SVG with svg.js
      const draw = SVG(svgNode as SVGSVGElement);

      // Find all elements with transform attributes
      const elementsWithTransform = draw.find('[transform]');

      elementsWithTransform.forEach((element: any) => {
        try {
          const transformAttr = element.attr('transform');
          if (!transformAttr) return;

          // Get the transformation matrix
          const ctm = element.node.getCTM();
          if (!ctm) return;

          const matrix = {
            a: ctm.a,
            b: ctm.b,
            c: ctm.c,
            d: ctm.d,
            e: ctm.e,
            f: ctm.f
          };

          // Apply transform based on element type
          if (element.type === 'path') {
            // For paths, transform the path data
            const pathString = element.attr('d');
            if (pathString) {
              // Apply matrix transformation to the path
              element.transform(matrix);
              
              // Create a new path with the transformation baked in
              const bbox = element.bbox();
              const arrayPath = element.array();
              
              // Transform each point in the path
              const transformedArray = arrayPath.map((segment: any[]) => {
                return segment.map((val: any, idx: number) => {
                  if (idx === 0) return val; // Keep command letter
                  if (typeof val !== 'number') return val;
                  
                  // Transform coordinates
                  const isX = (idx - 1) % 2 === 0;
                  if (isX) {
                    const x = val;
                    const y = segment[idx + 1] as number;
                    return matrix.a * x + matrix.c * y + matrix.e;
                  } else {
                    const x = segment[idx - 1] as number;
                    const y = val;
                    return matrix.b * x + matrix.d * y + matrix.f;
                  }
                });
              });
              
              element.plot(transformedArray);
            }
          } else if (element.type === 'circle') {
            // Transform circle to ellipse if needed, or convert to path
            const cx = parseFloat(element.attr('cx') || '0');
            const cy = parseFloat(element.attr('cy') || '0');
            const r = parseFloat(element.attr('r') || '0');
            
            const newCx = matrix.a * cx + matrix.c * cy + matrix.e;
            const newCy = matrix.b * cx + matrix.d * cy + matrix.f;
            
            element.attr({ cx: newCx, cy: newCy, r: r * Math.sqrt(matrix.a * matrix.a + matrix.b * matrix.b) });
          } else if (element.type === 'rect') {
            // Convert rect to path and transform
            const x = parseFloat(element.attr('x') || '0');
            const y = parseFloat(element.attr('y') || '0');
            const width = parseFloat(element.attr('width') || '0');
            const height = parseFloat(element.attr('height') || '0');
            
            // Create path from rect
            const pathData = `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height} L ${x} ${y + height} Z`;
            const pathElement = draw.path(pathData);
            
            // Copy attributes
            const attrs = element.attr();
            Object.keys(attrs).forEach(key => {
              if (!['x', 'y', 'width', 'height', 'transform'].includes(key)) {
                pathElement.attr(key, attrs[key]);
              }
            });
            
            // Transform the path
            const pathArray = pathElement.array();
            const transformedArray = pathArray.map((segment: any[]) => {
              const cmd = segment[0];
              if (cmd === 'M' || cmd === 'L') {
                const x = segment[1] as number;
                const y = segment[2] as number;
                return [cmd, matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f];
              }
              return segment;
            });
            
            pathElement.plot(transformedArray);
            element.replace(pathElement);
            return; // Skip removing transform as element is replaced
          } else if (element.type === 'line') {
            const x1 = parseFloat(element.attr('x1') || '0');
            const y1 = parseFloat(element.attr('y1') || '0');
            const x2 = parseFloat(element.attr('x2') || '0');
            const y2 = parseFloat(element.attr('y2') || '0');
            
            const newX1 = matrix.a * x1 + matrix.c * y1 + matrix.e;
            const newY1 = matrix.b * x1 + matrix.d * y1 + matrix.f;
            const newX2 = matrix.a * x2 + matrix.c * y2 + matrix.e;
            const newY2 = matrix.b * x2 + matrix.d * y2 + matrix.f;
            
            element.attr({ x1: newX1, y1: newY1, x2: newX2, y2: newY2 });
          } else if (element.type === 'polygon' || element.type === 'polyline') {
            const points = element.attr('points');
            if (points) {
              const coords = points.trim().split(/[\s,]+/).map((n: string) => parseFloat(n));
              const transformed = [];
              for (let i = 0; i < coords.length; i += 2) {
                const x = coords[i];
                const y = coords[i + 1];
                transformed.push(matrix.a * x + matrix.c * y + matrix.e);
                transformed.push(matrix.b * x + matrix.d * y + matrix.f);
              }
              const newPoints = transformed.join(' ');
              element.attr('points', newPoints);
            }
          }

          // Remove transform attribute
          element.attr('transform', null);
        } catch (err) {
          console.error('Error transforming element:', err);
        }
      });

      // Get the result
      return draw.svg();
    } finally {
      document.body.removeChild(tempDiv);
    }
  };

  const handleFileUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setError('');

    if (!file.type.includes('svg')) {
      setError('Please upload an SVG file');
      setSvgContent(null);
      setTransforms([]);
      setTransformedSvg(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        setSvgContent(content);
        const extractedTransforms = extractTransforms(content);
        setTransforms(extractedTransforms);
        
        // Apply transforms to create new SVG
        if (extractedTransforms.length > 0) {
          const transformed = applyTransformsToSvg(content);
          setTransformedSvg(transformed);
        } else {
          setTransformedSvg(null);
        }
      } catch (err) {
        setError((err as Error).message || 'Error parsing SVG file');
        setSvgContent(null);
        setTransforms([]);
        setTransformedSvg(null);
      }
    };
    reader.onerror = () => {
      setError('Error reading file');
      setSvgContent(null);
      setTransforms([]);
      setTransformedSvg(null);
    };
    reader.readAsText(file);
  };

  return (
    <div className="App">
      <h1>SVG Transform Viewer</h1>
      
      <div className="upload-section">
        <div className="file-input-wrapper">
          <label htmlFor="svg-upload" className="file-input-label">
            Choose SVG File
          </label>
          <input
            id="svg-upload"
            type="file"
            accept=".svg,image/svg+xml"
            onChange={handleFileUpload}
            className="file-input"
          />
          {fileName && <div className="file-name">Selected: {fileName}</div>}
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      {svgContent && (
        <div className="svg-preview">
          <h2>SVG Preview</h2>
          <div className="svg-container" dangerouslySetInnerHTML={{ __html: svgContent }} />
        </div>
      )}

      {svgContent && (
        <div className="transforms-section">
          <h2>Extracted Transforms ({transforms.length})</h2>
          {transforms.length === 0 ? (
            <div className="no-transforms">No transforms found in this SVG</div>
          ) : (
            transforms.map((transform, idx) => (
              <div key={idx} className="transform-item">
                <div className="transform-element">
                  &lt;{transform.element}
                  {transform.id && ` id="${transform.id}"`}
                  {transform.class && ` class="${transform.class}"`}
                  &gt;
                </div>
                <div className="transform-original">
                  <span className="transform-label">Original Transform:</span>
                  <code className="transform-value">{transform.originalTransform}</code>
                </div>
                <div className="transform-applied">
                  <span className="transform-label">Applied Matrix:</span>
                  <code className="transform-matrix">{transform.matrixString}</code>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {transformedSvg && (
        <div className="svg-preview">
          <h2>Transformed SVG (No Transform Attributes)</h2>
          <div className="svg-container" dangerouslySetInnerHTML={{ __html: transformedSvg }} />
          <div style={{ marginTop: '20px', textAlign: 'center' }}>
            <button 
              onClick={() => {
                const blob = new Blob([transformedSvg], { type: 'image/svg+xml' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = fileName.replace('.svg', '-transformed.svg');
                a.click();
                URL.revokeObjectURL(url);
              }}
              style={{
                padding: '10px 20px',
                background: '#28a745',
                color: 'white',
                border: 'none',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '14px'
              }}
            >
              Download Transformed SVG
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;

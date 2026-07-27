import type { PointAttributes } from '../types';

/**
 * Extract point attributes from COPC view data
 */
export class PointDataExtractor {
  /**
   * Extract point positions and attributes from view
   */
  static extractPoints(view: any, pointCount: number): PointAttributes {
    // Create getters for dimensions
    const getX = view.getter('X');
    const getY = view.getter('Y');
    const getZ = view.getter('Z');

    // Create position array (x, y, z per point)
    const positions = new Float32Array(pointCount * 3);

    for (let i = 0; i < pointCount; i++) {
      positions[i * 3] = getX(i);
      positions[i * 3 + 1] = getY(i);
      positions[i * 3 + 2] = getZ(i);
    }

    const result: PointAttributes = { positions };

    // Extract colors if available
    if (view.dimensions.Red && view.dimensions.Green && view.dimensions.Blue) {
      const getRed = view.getter('Red');
      const getGreen = view.getter('Green');
      const getBlue = view.getter('Blue');

      const colors = new Uint8Array(pointCount * 3);
      for (let i = 0; i < pointCount; i++) {
        // Convert from 16-bit to 8-bit color
        colors[i * 3] = Math.floor((getRed(i) / 65535) * 255);
        colors[i * 3 + 1] = Math.floor((getGreen(i) / 65535) * 255);
        colors[i * 3 + 2] = Math.floor((getBlue(i) / 65535) * 255);
      }
      result.colors = colors;
    }

    // Extract intensity if available
    if (view.dimensions.Intensity) {
      const getIntensity = view.getter('Intensity');
      const intensities = new Uint16Array(pointCount);
      for (let i = 0; i < pointCount; i++) {
        intensities[i] = getIntensity(i);
      }
      result.intensities = intensities;
    }

    // Extract classification if available
    if (view.dimensions.Classification) {
      const getClassification = view.getter('Classification');
      const classifications = new Uint8Array(pointCount);
      for (let i = 0; i < pointCount; i++) {
        classifications[i] = getClassification(i);
      }
      result.classifications = classifications;
    }

    return result;
  }

  /**
   * Apply color based on color mode
   */
  static applyColorMode(
    attributes: PointAttributes,
    colorMode: string
  ): Uint8Array {
    const pointCount = attributes.positions.length / 3;
    const colors = new Uint8Array(pointCount * 3);

    switch (colorMode) {
      case 'rgb':
        if (attributes.colors) {
          colors.set(attributes.colors);
        } else {
          // Default white if no RGB data
          colors.fill(255);
        }
        break;

      case 'intensity':
        if (attributes.intensities) {
          for (let i = 0; i < pointCount; i++) {
            const intensity = Math.floor((attributes.intensities[i] / 65535) * 255);
            colors[i * 3] = intensity;
            colors[i * 3 + 1] = intensity;
            colors[i * 3 + 2] = intensity;
          }
        }
        break;

      case 'classification':
        if (attributes.classifications) {
          for (let i = 0; i < pointCount; i++) {
            const cls = attributes.classifications[i];
            const color = this.getClassificationColor(cls);
            colors[i * 3] = color[0];
            colors[i * 3 + 1] = color[1];
            colors[i * 3 + 2] = color[2];
          }
        }
        break;

      case 'elevation':
        // Use Z coordinate for elevation coloring
        const positions = attributes.positions;
        let minZ = Infinity;
        let maxZ = -Infinity;

        for (let i = 0; i < pointCount; i++) {
          const z = positions[i * 3 + 2];
          minZ = Math.min(minZ, z);
          maxZ = Math.max(maxZ, z);
        }

        const range = maxZ - minZ;
        for (let i = 0; i < pointCount; i++) {
          const z = positions[i * 3 + 2];
          const normalized = range > 0 ? (z - minZ) / range : 0;
          const color = this.getElevationColor(normalized);
          colors[i * 3] = color[0];
          colors[i * 3 + 1] = color[1];
          colors[i * 3 + 2] = color[2];
        }
        break;

      default:
        colors.fill(255);
    }

    return colors;
  }

  /**
   * Get color for classification value
   * Includes Autzen stadium dataset classifications (21 categories)
   */
  private static getClassificationColor(classification: number): [number, number, number] {
    // Combined ASPRS standard + Autzen custom classifications
    const colors: Record<number, [number, number, number]> = {
      // Standard ASPRS classifications
      0: [128, 128, 128], // Never classified
      1: [128, 128, 128], // Unassigned
      2: [165, 42, 42],   // Ground (brown)
      3: [50, 205, 50],   // Low Vegetation (light green)
      4: [34, 139, 34],   // Medium Vegetation (forest green)
      5: [34, 139, 34],   // High Vegetation (forest green)
      6: [255, 140, 0],   // Building (dark orange)
      7: [64, 64, 64],    // Low Point (dark gray)
      8: [128, 128, 128], // Reserved
      9: [65, 105, 225],  // Water (royal blue)
      10: [128, 128, 128], // Rail
      11: [192, 192, 192], // Road Surface (silver)
      12: [128, 128, 128], // Reserved
      13: [255, 215, 0],  // Wire - Guard (Shield) (gold)
      14: [255, 215, 0],  // Wire - Conductor (Phase) (gold)
      15: [128, 128, 128], // Transmission Tower (gray)
      16: [255, 215, 0],  // Wire-Structure Connector (High Tension) (gold)
      17: [210, 180, 140], // Bridge Deck (tan)
      18: [128, 128, 128], // High Noise (gray)
      19: [192, 192, 192], // Overhead Structure (silver)

      // Autzen custom classifications
      64: [255, 215, 0],  // Wire (gold)
      65: [220, 20, 60],  // Car (crimson)
      66: [255, 69, 0],   // Truck (orange red)
      67: [0, 191, 255],  // Boat (deep sky blue)
      68: [139, 69, 19],  // Barrier (saddle brown)
      69: [255, 99, 71],  // Bike (tomato)
      70: [255, 182, 193], // Dog (light pink)
      71: [0, 206, 209],  // Kayak (dark turquoise)
      72: [138, 43, 226], // Traffic Cone (blue violet)
      73: [255, 105, 180], // Sign (hot pink)
      74: [255, 20, 147], // Bench (deep pink)
      75: [72, 61, 139]   // Light Pole (dark slate blue)
    };

    return colors[classification] || [255, 255, 255];
  }

  /**
   * Get color for normalized elevation (0-1)
   */
  private static getElevationColor(normalized: number): [number, number, number] {
    // Simple blue to red gradient
    const r = Math.floor(normalized * 255);
    const g = 0;
    const b = Math.floor((1 - normalized) * 255);
    return [r, g, b];
  }
}

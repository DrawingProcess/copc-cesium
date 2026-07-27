import { CoordinateTransform } from '../src/transform/CoordinateTransform';

// Real WKT embedded in the Autzen Stadium COPC test dataset (NAD83 / Oregon
// GIC Lambert, feet, + a NAVD88 vertical CRS wrapped in a COMPD_CS). This is
// exactly the WKT that originally exposed the COMPD_CS and linear-unit bugs.
const AUTZEN_COMPD_CS_WKT =
  'COMPD_CS["NAD83 / Oregon GIC Lambert (ft) + NAVD88 height (ftUS)",' +
  'PROJCS["NAD83 / Oregon GIC Lambert (ft)",' +
  'GEOGCS["NAD83",' +
  'DATUM["North_American_Datum_1983",' +
  'SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],' +
  'AUTHORITY["EPSG","6269"]],' +
  'PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],' +
  'UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],' +
  'AUTHORITY["EPSG","4269"]],' +
  'PROJECTION["Lambert_Conformal_Conic_2SP"],' +
  'PARAMETER["latitude_of_origin",41.75],' +
  'PARAMETER["central_meridian",-120.5],' +
  'PARAMETER["standard_parallel_1",43],' +
  'PARAMETER["standard_parallel_2",45.5],' +
  'PARAMETER["false_easting",1312335.958],' +
  'PARAMETER["false_northing",0],' +
  'UNIT["foot",0.3048,AUTHORITY["EPSG","9002"]],' +
  'AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","2992"]],' +
  'VERT_CS["NAVD88 height (ftUS)",' +
  'VERT_DATUM["North American Vertical Datum 1988",2005,AUTHORITY["EPSG","5103"]],' +
  'UNIT["US survey foot",0.304800609601219,AUTHORITY["EPSG","9003"]],' +
  'AXIS["Gravity-related height",UP],AUTHORITY["EPSG","6360"]]]';

describe('CoordinateTransform', () => {
  describe('COMPD_CS / linear unit handling (Autzen dataset WKT)', () => {
    const transform = new CoordinateTransform(AUTZEN_COMPD_CS_WKT);

    it('extracts only the horizontal PROJCS, not the COMPD_CS wrapper or VERT_CS', () => {
      const source = transform.getSourceProjection();
      expect(source.startsWith('PROJCS[')).toBe(true);
      expect(source).not.toContain('COMPD_CS[');
      expect(source).not.toContain('VERT_CS[');
    });

    it('picks the PROJCS linear unit (foot), not the nested GEOGCS angular unit or VERT_CS unit', () => {
      expect(transform.getLinearUnitScale()).toBeCloseTo(0.3048, 10);
    });

    it('needs transformation and reprojects the projection origin back to (lon_0, lat_0)', () => {
      expect(transform.needsTransformation()).toBe(true);

      // At the projection's own false_easting/false_northing, the point IS
      // the origin (central_meridian, latitude_of_origin) by definition.
      const [lon, lat] = transform.transformToWGS84(1312335.958, 0);
      expect(lon).toBeCloseTo(-120.5, 1);
      expect(lat).toBeCloseTo(41.75, 1);
    });

    it('applies the linear unit scale when computing relative (meters) coordinates', () => {
      const originX = 1000;
      const originY = 2000;
      const originZ = 0;
      // One point 10 (feet) away from the origin on each axis.
      const positions = new Float32Array([originX + 10, originY + 10, originZ + 10]);

      const relative = transform.toRelativeCoordinates(positions, originX, originY, originZ);

      expect(relative[0]).toBeCloseTo(10 * 0.3048, 5);
      expect(relative[1]).toBeCloseTo(10 * 0.3048, 5);
      expect(relative[2]).toBeCloseTo(10 * 0.3048, 5);
    });

    it('applies the same scale/origin convention to bounding boxes', () => {
      const bounds = { minX: 900, minY: 1900, minZ: -5, maxX: 1100, maxY: 2100, maxZ: 5 };
      const relative = transform.toRelativeBounds(bounds, 1000, 2000, 0);

      expect(relative.minX).toBeCloseTo(-100 * 0.3048, 5);
      expect(relative.maxX).toBeCloseTo(100 * 0.3048, 5);
      expect(relative.minZ).toBeCloseTo(-5 * 0.3048, 5);
      expect(relative.maxZ).toBeCloseTo(5 * 0.3048, 5);
    });
  });

  describe('Korean EPSG shortcuts', () => {
    it('recognizes Korea 2000 / Central Belt by name and treats it as already-metric', () => {
      const transform = new CoordinateTransform('...Korea_2000...');
      expect(transform.getSourceProjection()).toBe('EPSG:5186');
      expect(transform.needsTransformation()).toBe(true);
      // Korean TM defs are already in meters, so no extra scaling should apply.
      expect(transform.getLinearUnitScale()).toBe(1);
    });

    it('recognizes EPSG:5187 by code', () => {
      const transform = new CoordinateTransform('some wkt mentioning 5187');
      expect(transform.getSourceProjection()).toBe('EPSG:5187');
    });
  });

  describe('EPSG projection correctness (real coordinate pairs)', () => {
    // At (x_0, y_0) a transverse Mercator projection's own false
    // easting/northing IS the projection origin (lon_0, lat_0) by
    // definition - a strong, def-independent check that catches wrong
    // lon_0/y_0 constants (e.g. a copy-paste from the wrong EPSG zone).
    it('EPSG:5186 (Korea 2000 / Central Belt 2010) origin maps to lon 127, lat 38', () => {
      const transform = new CoordinateTransform('...Korea_2000...');
      const [lon, lat] = transform.transformToWGS84(200000, 600000);
      expect(lon).toBeCloseTo(127, 6);
      expect(lat).toBeCloseTo(38, 6);
    });

    it('EPSG:5187 (Korea 2000 / East Belt 2010) origin maps to lon 129, lat 38', () => {
      const transform = new CoordinateTransform('some wkt mentioning 5187');
      const [lon, lat] = transform.transformToWGS84(200000, 600000);
      expect(lon).toBeCloseTo(129, 6);
      expect(lat).toBeCloseTo(38, 6);
    });

    it('EPSG:5185 (Korea 2000 / West Belt 2010) origin maps to lon 125, lat 38', () => {
      const transform = new CoordinateTransform('some wkt mentioning 5185');
      const [lon, lat] = transform.transformToWGS84(200000, 600000);
      expect(lon).toBeCloseTo(125, 6);
      expect(lat).toBeCloseTo(38, 6);
    });

    it('EPSG:3857 (Web Mercator) round-trips a known point (Seoul City Hall) back to WGS84', () => {
      // Not one of the special-cased Korean codes - relies entirely on
      // proj4's own built-in EPSG:3857 definition.
      const transform = new CoordinateTransform('EPSG:3857');
      expect(transform.getSourceProjection()).toBe('EPSG:3857');
      // Seoul City Hall in EPSG:3857 (verified via proj4 forward from WGS84
      // 126.9784, 37.5665).
      const [lon, lat] = transform.transformToWGS84(14135170.83, 4518366.51);
      expect(lon).toBeCloseTo(126.9784, 2);
      expect(lat).toBeCloseTo(37.5665, 2);
    });
  });

  describe('no CRS info', () => {
    it('defaults to WGS84 and skips transformation entirely', () => {
      const transform = new CoordinateTransform('');
      expect(transform.getSourceProjection()).toBe('EPSG:4326');
      expect(transform.needsTransformation()).toBe(false);
      expect(transform.getLinearUnitScale()).toBe(1);

      // No transformer configured -> coordinates pass through unchanged.
      expect(transform.transformToWGS84(1.5, 2.5, 3.5)).toEqual([1.5, 2.5, 3.5]);
    });
  });
});

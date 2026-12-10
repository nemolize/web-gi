"""Extract Westminster elevations from the two Environment Agency GeoTIFFs."""

import argparse

import numpy as np
import rasterio
from rasterio.windows import Window


WEST, SOUTH, EAST, NORTH = 529840, 178990, 530841, 179991
SPLIT_EASTING = 530000


def read_crop(path, west, east):
    with rasterio.open(path) as src:
        transform = src.transform
        left, bottom, right, top = src.bounds
        if (
            src.crs is None
            or src.crs.to_epsg() != 27700
            or (transform.a, transform.b, transform.d, transform.e) != (1, 0, 0, -1)
            or not (left <= west < east <= right and bottom <= SOUTH < NORTH <= top)
            or not (west - left).is_integer()
            or not (top - NORTH).is_integer()
            or src.count != 1
        ):
            raise ValueError(f"{path}: expected a 1 m British National Grid DSM covering the crop")
        elevations = src.read(
            1, window=Window(west - left, top - NORTH, east - west, NORTH - SOUTH),
            masked=True,
        )
        if np.ma.is_masked(elevations) or not np.isfinite(elevations).all():
            raise ValueError(f"{path}: missing or non-finite elevations in the crop")
        return elevations.data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("west_tif", help="TQ27ne_LZ_DSM_1m.tif")
    parser.add_argument("east_tif", help="TQ37nw_LZ_DSM_1m.tif")
    parser.add_argument("out_grid")
    args = parser.parse_args()
    west = read_crop(args.west_tif, WEST, SPLIT_EASTING)
    east = read_crop(args.east_tif, SPLIT_EASTING, EAST)
    np.concatenate((west, east), axis=1).astype("<f4").tofile(args.out_grid)


if __name__ == "__main__":
    main()

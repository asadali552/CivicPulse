import React, { lazy, Suspense, useState } from 'react';

const VectorMap = lazy(() => import('./VectorMap.jsx'));
const RasterMap = lazy(() => import('./RasterMap.jsx'));
const RasterPicker = lazy(() => import('./RasterMap.jsx').then(module => ({ default: module.LocationPicker })));

export default function MapCanvas(props) {
  const [useRaster, setUseRaster] = useState(false);
  return <Suspense fallback={<div className="uf-map-placeholder" role="status">Loading map…</div>}>
    {useRaster
      ? props.pickLocation
        ? <RasterPicker target={props.target} onPick={(latitude, longitude) => props.pickLocation({ latitude, longitude })} />
        : <RasterMap {...props} />
      : <VectorMap {...props} onFallback={() => setUseRaster(true)} />}
  </Suspense>;
}

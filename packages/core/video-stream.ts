// Phones store portrait video as landscape frames plus a display rotation; report the size as shown.
export function displayedStream<
  T extends { width?: number; height?: number; side_data_list?: { rotation?: number }[] },
>(stream: T | undefined) {
  const rotation = stream?.side_data_list?.find((data) => data.rotation !== undefined)?.rotation
  return stream && Math.abs(rotation ?? 0) % 180 === 90
    ? { ...stream, width: stream.height, height: stream.width }
    : stream
}

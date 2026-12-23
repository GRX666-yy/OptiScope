"""Non-blocking (bounded, best effort) solver event transport for one worker."""
import json
import queue
import sys
import threading
from contextlib import contextmanager

_channel = None


@contextmanager
def streaming(active):
    global _channel
    if not active:
        yield
        return
    channel = queue.Queue(maxsize=256)

    def writer():
        for msg in iter(channel.get, None):
            try:
                data = json.dumps(msg, allow_nan=False, separators=(',', ':'))
                sys.stdout.buffer.write(b'@@event '+data.encode('ascii')+b'\n')
                sys.stdout.buffer.flush()
            except (ValueError, TypeError, OverflowError):
                continue

    thread = threading.Thread(target=writer, daemon=True)
    thread.start()
    _channel = channel
    try:
        yield
    finally:
        _channel = None
        channel.put(None)
        thread.join()


def publish(event):
    if _channel is not None:
        sample = {k: event[k] for k in ('t','v','b','tag','lp','id','count','bits') if k in event}
        if 'x' in event:
            sample['count'] = len(event['x'])
            sample['x'] = event['x'][:2000]
        try:
            _channel.put_nowait(sample)
        except queue.Full:
            pass


class EventLog(list):
    def append(self, event):
        super().append(event)
        publish(event)


def linear_view(result, d):
    """Keep model geometry independent of the selected solver and search method."""
    n, m = len(d['variables']), len(d['constraints'])
    if not n or len(result['names']) != n:
        return
    if n <= 2000 and m <= 2500 and sum(len(row[0]) for row in d['constraints']) <= 400000:
        result['geom' if n <= 3 else 'slice_model'] = d
    else:
        # Preserve signed sparsity for very large imports without duplicating the full model.
        bins = {}
        for i,(row,_,_) in enumerate(d['constraints']):
            for j,value in (row.items() if isinstance(row,dict) else enumerate(row)):
                if value:
                    key = (i*32//m, int(j)*64//n)
                    cell = bins.setdefault(key,[0,0])
                    cell[int(value<0)] += 1
        result['matrix_summary'] = dict(rows=m,cols=n,cells=[[*k,*v] for k,v in bins.items()])

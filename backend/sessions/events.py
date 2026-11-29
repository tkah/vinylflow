"""Value types crossing the Session/Pipeline seam."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Optional


@dataclass(frozen=True)
class TitleSourceSpec:
    """Movements/titles borrowed from another Discogs release for one work of the primary
    (see ``metadata_handler.with_borrowed_work``).  ``assignments`` is
    ``((new_position, source_position), ...)``; ``donor_position`` None = plain donor tracks."""

    release_id: int
    replace_position: str
    donor_position: Optional[str]
    assignments: tuple[tuple[str, str], ...]


@dataclass(frozen=True)
class OutputSpec:
    """What the caller wants the Pipeline to produce."""

    output_format: str
    output_dir: Path
    flac_compression: int = 5
    rumble_filter: bool = False
    declick: str = "off"  # off | light | medium | strong
    hum_filter: bool = False  # mains-hum notch (hum_freq 50|60 Hz + harmonics)
    hum_freq: int = 60
    hiss_reduction: str = "off"  # off | light | medium | strong
    noise_profile: Optional[Any] = None  # audio_processor.NoiseProfile for the hiss filter
    album_gain: bool = False
    shared_album: bool = False  # suppress local gain measurement when a group already measured it
    shared_gain_db: Optional[float] = None
    defer_completion: bool = False  # group finalization writes shared tags before Session completion
    replaygain: bool = True
    track_numbering: str = "sequential_disc_per_lp"
    # Vinyl positions exported by the whole job (an album job: every recording), so
    # sequential numbering and totals span them; () = just this file's tracks.
    job_positions: tuple[str, ...] = ()
    bit_depth: str = "source"  # "source" | "24"
    # The user's own tracks and renames as (position, title): applied to a per-job copy of
    # the Discogs release (metadata_handler.with_custom_tracks).
    custom_tracks: tuple[tuple[str, str], ...] = ()
    # Movements borrowed from another release; applied before ``custom_tracks``.
    title_source: Optional[TitleSourceSpec] = None
    # Title split (index) track parts "Work: Movement"; False = the bare part title
    # (WORK/TIT1 tags are written either way).
    prefix_part_titles: bool = True
    # Positions of the index (umbrella) tracks the user split into parts, sorted: the client says so,
    # the job's own positions cannot (a side exported alone still numbers after a split work elsewhere).
    split_works: tuple[str, ...] = ()
    # Look up the album's Wikipedia lead paragraph for the Comment tag. Off on the spec so
    # callers that build one directly never touch the network; api._output_spec resolves the setting.
    album_description: bool = False


@dataclass(frozen=True)
class ProgressEvent:
    """One observable step of a Pipeline run.

    The Pipeline emits these via the caller-supplied callback.  Adapters
    (WebSocket broadcaster, CLI stdout printer) consume the same shape.
    """

    phase: str
    fraction: float
    message: str
    track_index: Optional[int] = None
    track_total: Optional[int] = None
    error: Optional[str] = None


@dataclass
class ProcessingRun:
    """Record of one Pipeline execution attempt against a Session.

    A Session may accumulate multiple runs over its lifetime (re-process
    after fixing mappings).  ``last_run`` on the Session points at the
    most recent.

    ``final_fraction`` and ``message`` track current progress while the
    run is in flight; on completion ``final_fraction`` is set to 1.0.
    """

    started_at: datetime
    completed_at: Optional[datetime] = None
    output_folder: Optional[Path] = None
    output_files: list[str] = field(default_factory=list)
    final_fraction: float = 0.0
    message: str = ""
    error: Optional[str] = None
    # Every distinct ``Warning:`` progress message of the run, in order: the live message is replaced
    # by the next step within moments, so the run keeps them for the client to show on completion.
    warnings: list[str] = field(default_factory=list)
    # Identifies this run: a client tab that did not start it dedupes its warning toasts per run, not per file.
    run_id: str = field(default_factory=lambda: uuid.uuid4().hex)

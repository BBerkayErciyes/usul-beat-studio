"""The network in PyTorch. usul_worker.beat.learned.GruModel does the same with integers."""

import torch
from torch import nn
from usul_worker.beat.learned import COMBINATIONS, FEATURES, OFFSET_BINS, VELOCITY_BINS, VOICES

DETAILS = VELOCITY_BINS + OFFSET_BINS


class DrumNetwork(nn.Module):
    def __init__(self, hidden: int, dropout: float) -> None:
        super().__init__()
        self.hidden = hidden
        self.gru = nn.GRU(FEATURES, hidden, batch_first=True)
        self.dropout = nn.Dropout(dropout)
        self.combination = nn.Linear(hidden, COMBINATIONS)
        self.detail = nn.Linear(hidden + len(VOICES), len(VOICES) * DETAILS)

    def forward(self, inputs: torch.Tensor, combinations: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """Logits of the combinations, and of velocity and offset for the combinations that were played."""
        states, _ = self.gru(inputs)
        states = self.dropout(states)
        played = (combinations.unsqueeze(-1) >> torch.arange(len(VOICES)) & 1).float()
        details = self.detail(torch.cat([states, played], -1))
        return self.combination(states), details.reshape(*combinations.shape, len(VOICES), DETAILS)


def losses(
    network: DrumNetwork,
    inputs: torch.Tensor,
    combinations: torch.Tensor,
    velocities: torch.Tensor,
    offsets: torch.Tensor,
    mask: torch.Tensor,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    """Summed negative log likelihood of hits, velocity and offset, and the number of steps."""
    logits, details = network(inputs, combinations)
    hits = nn.functional.cross_entropy(logits[mask], combinations[mask], reduction="sum")
    values = []
    for part, targets in (
        (details[..., :VELOCITY_BINS], velocities),
        (details[..., VELOCITY_BINS:], offsets),
    ):
        sounding = mask.unsqueeze(-1) & (targets >= 0)
        values.append(nn.functional.cross_entropy(part[sounding], targets[sounding], reduction="sum"))
    return hits, values[0], values[1], mask.sum()

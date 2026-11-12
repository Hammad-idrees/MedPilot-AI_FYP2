"""Custom scikit-learn steps. They live in their own module so saved models can be unpickled anywhere."""
import numpy as np
from sklearn.base import BaseEstimator, TransformerMixin


class LogColumns(BaseEstimator, TransformerMixin):
    """Applies log(1 + x) to the chosen columns.

    Lab values such as creatinine and urea are strongly right-skewed; on the raw scale a few extreme
    patients swamp the difference between a normal and a mildly raised result.
    """

    def __init__(self, indices=()):
        self.indices = indices

    def fit(self, X, y=None):
        return self

    def transform(self, X):
        result = np.array(X, dtype=float, copy=True)
        if len(self.indices):
            result[:, list(self.indices)] = np.log1p(np.clip(result[:, list(self.indices)], 0, None))
        return result

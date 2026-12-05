from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint

from app.database import Base


class ChessProfile(Base):
    __tablename__ = "chess_profiles"
    __table_args__ = (UniqueConstraint("user_id", "platform", "username"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    platform = Column(String(12), nullable=False)
    username = Column(String(40), nullable=False)
    sync_state = Column(String(12), nullable=False, default="queued")
    last_sync = Column(DateTime)
    sync_error = Column(String(240))
    claim = Column(String(32))
    lease_until = Column(DateTime)
    retry_at = Column(DateTime)


class ChessGame(Base):
    __tablename__ = "chess_games"
    __table_args__ = (
        UniqueConstraint("profile_id", "external_id"),
        Index("ix_chess_games_profile_date", "profile_id", "played_at"),
        Index("ix_chess_games_analysis_state_date", "analysis_state", "played_at"),
    )

    id = Column(Integer, primary_key=True)
    profile_id = Column(Integer, ForeignKey("chess_profiles.id", ondelete="CASCADE"), nullable=False)
    external_id = Column(String(64), nullable=False)
    url = Column(String(180), nullable=False)
    played_at = Column(DateTime, nullable=False)
    speed = Column(String(24), nullable=False)
    variant = Column(String(32), nullable=False)
    color = Column(String(5), nullable=False)
    result = Column(String(10), nullable=False)
    opponent = Column(String(80), nullable=False)
    rating = Column(Integer)
    rated = Column(Boolean, nullable=False)
    time_control = Column(String(32))
    opening = Column(String(180), nullable=False)
    eco = Column(String(4), nullable=False)
    plies = Column(Integer, nullable=False)
    pgn = Column(Text, nullable=False)
    analysis_state = Column(String(12), nullable=False, default="queued")
    analysis = Column(Text)
    claim = Column(String(32))
    lease_until = Column(DateTime)
    attempts = Column(Integer, nullable=False, default=0)


class ChessLineScore(Base):
    __tablename__ = "chess_line_scores"
    __table_args__ = (UniqueConstraint("game_id", "ply", "kind"),)

    id = Column(Integer, primary_key=True)
    game_id = Column(Integer, ForeignKey("chess_games.id", ondelete="CASCADE"), nullable=False)
    ply = Column(Integer, nullable=False)
    kind = Column(String(12), nullable=False)
    positions = Column(Text, nullable=False)
    scores = Column(Text)
    analysis_state = Column(String(12), nullable=False, default="queued", index=True)
    claim = Column(String(32))
    lease_until = Column(DateTime)
    attempts = Column(Integer, nullable=False, default=0)


class ChessOpeningAnalysis(Base):
    __tablename__ = "chess_opening_analysis"
    __table_args__ = (UniqueConstraint("play", "compare"),)

    id = Column(Integer, primary_key=True)
    play = Column(Text, nullable=False)
    compare = Column(String(5), nullable=False)
    analysis_state = Column(String(12), nullable=False, default="queued", index=True)
    claim = Column(String(32))
    lease_until = Column(DateTime)
    attempts = Column(Integer, nullable=False, default=0)
    analysis = Column(Text)

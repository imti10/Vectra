from PIL import Image, ImageFilter, ImageEnhance
from pathlib import Path
import cv2
import numpy as np


def validate_image(file):

    extension = Path(file.filename).suffix.lower().replace(".", "")

    if extension not in {"jpg", "jpeg", "png", "webp"}:
        raise ValueError("Unsupported image format")

    try:
        image = Image.open(file.stream)

        image.verify()

        file.stream.seek(0)

        image = Image.open(file.stream)

        width, height = image.size

        if width <= 0 or height <= 0:
            raise ValueError("Invalid image dimensions")

        if width * height > 40000000:
            raise ValueError("Image dimensions are too large")

        file.stream.seek(0)

        return width, height

    except Exception as error:

        file.stream.seek(0)

        raise ValueError("Invalid image file") from error


def apply_processing(input_path, output_path, operation):

    image = cv2.imread(str(input_path))

    if image is None:
        raise ValueError("Unable to read image")

    if operation == "grayscale":

        result = cv2.cvtColor(
            image,
            cv2.COLOR_BGR2GRAY
        )

    elif operation == "blur":

        result = cv2.GaussianBlur(
            image,
            (15, 15),
            0
        )

    elif operation == "sharpen":

        kernel = np.array([
            [0, -1, 0],
            [-1, 5, -1],
            [0, -1, 0]
        ])

        result = cv2.filter2D(
            image,
            -1,
            kernel
        )

    else:

        raise ValueError("Unsupported processing operation")

    success = cv2.imwrite(str(output_path), result)

    if not success:
        raise ValueError("Unable to save processed image")

    return output_path
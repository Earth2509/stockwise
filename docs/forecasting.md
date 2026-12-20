# Seven-day demand forecasting model comparison

## Objective and data

Estimate the quantity sold per active product for each of the next seven Bangkok business dates. The pipeline uses observed units sold as the demand target. Zero-sales days are represented explicitly, while demand lost to stockouts remains unobserved.

The reproducible demonstration uses a synthetic dataset with five product series and 180 dates per product (900 product-days). Seed 42 produces weekly patterns, noise, gradual variation and occasional zero-demand dates. The demonstration measures performance on the simulated data. It does not establish forecasting accuracy for an actual warehouse.

## Models

| Model | Method and configuration |
| --- | --- |
| Moving Average | Average the previous seven daily quantities and recursively include predictions when forecasting later days. |
| Seasonal Naive | Use the quantity from seven days earlier to preserve the previous weekly pattern. |
| Random Forest Regressor | Fit a separate model per product using weekday, month, lags 1/7/14/28 and shifted 7/14/28-day rolling means. Use 100 trees, maximum depth 8, minimum leaf size 2, random seed 42 and one worker. |

Forecast quantities are nonnegative continuous estimates in units. Keep fractional predictions through comparison and round only when a later inventory decision requires whole units.

## Evaluation protocol

1. Split the history chronologically into training, seven validation dates and seven test dates. Leave the first 28 dates as feature warm-up within training. A product must have at least 28 complete training feature rows and both evaluation horizons.
2. Fit each candidate using only the training period. Generate seven validation predictions from the training cutoff, adding each prediction to the history used by the following forecast day.
3. Select the model per product with the lowest validation MAE, followed by validation RMSE and the fixed order Moving Average, Seasonal Naive, Random Forest for exact ties.
4. Refit each candidate on training plus validation observations. Forecast the seven test dates recursively from that cutoff. Test targets are used for scoring after predictions are generated.
5. Refit each validation-selected model on all available observed history and forecast the next seven dates. Test errors provide an estimate of the selected model's held-out accuracy.

This process avoids using actual quantities within either seven-day evaluation horizon as input to its predictions. Historical features for fitting are shifted before rolling calculations. Calendar variables for future dates are known in advance.

Mean Absolute Error (MAE) is the average absolute prediction error. Root Mean Squared Error (RMSE) is the square root of the average squared error, making larger errors more influential. Both metrics are expressed in units sold; lower values indicate smaller errors. Overall results pool the 35 product-date errors per model and split. Each product has equal date coverage in the demonstration.

## Reproducible synthetic results

Experiment environment: Python 3.12.16, Pandas 2.3.3, Scikit-learn 1.10.0.

| Period | Dates | Product-days |
| --- | --- | ---: |
| Training (including warm-up) | 2026-05-11 to 2026-10-23 | 830 |
| Validation | 2026-10-24 to 2026-10-30 | 35 |
| Test | 2026-10-31 to 2026-11-06 | 35 |
| Next forecast | 2026-11-07 to 2026-11-13 | 35 |

| Model | Validation MAE | Validation RMSE | Test MAE | Test RMSE |
| --- | ---: | ---: | ---: | ---: |
| Moving Average | 1.3557 | 1.9672 | 1.9611 | 2.6746 |
| Seasonal Naive | 1.7143 | 2.2804 | 2.0000 | 2.7464 |
| Random Forest | **1.3273** | **1.7412** | **1.3324** | **1.8177** |

Random Forest has the lowest pooled MAE and RMSE in both splits for this synthetic experiment. The per-product strategy selected the following models using validation scores before measuring test errors.

| Product ID | Selected model | Validation MAE | Validation RMSE | Test MAE | Test RMSE |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Random Forest | 1.1096 | 1.3286 | 1.1910 | 1.4654 |
| 2 | Random Forest | 2.4350 | 2.7401 | 2.5731 | 2.9538 |
| 3 | Moving Average | 0.7086 | 0.8978 | 1.1302 | 1.5637 |
| 4 | Seasonal Naive | 0.4286 | 0.6547 | 0.2857 | 0.5345 |
| 5 | Moving Average | 1.2680 | 1.7007 | 2.2866 | 2.7851 |

Use validation-selected model per product for subsequent forecasting so the method can adapt to different demand patterns. The example shows that simple statistical baselines can remain competitive for individual products. Reevaluation on additional recorded sales is required before using these error estimates for real inventory decisions.

Run the demonstration and inspect its CSV outputs using the [forecasting data and model guide](../ml-service/README.md#model-comparison).
